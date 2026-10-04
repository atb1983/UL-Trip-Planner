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
// The collapsible-card switch has ONE owner (js/card-toggle.mjs) and the
// weight card's head now calls it. Inject the real module; without it the
// widget's mount throws and every group in this file crashes.
const cardToggleSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'card-toggle.mjs'), 'utf8');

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
  // card-toggle.mjs — must load BEFORE GearPackRender, which uses
  // `cardToggleButtonHtml` for the pack advisory's caption.
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* best-effort */ }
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
    t.assert(after['Tent'] === true && after['Sun Hoody'] === true
      && after['Map + Compass'] === true,
      'Pack All covers the WHOLE list the badge counts, closet rows included — '
        + 'the button and the number beside it must not describe different sets');
    t.assert(toasts.length === 1 && /4 checklist item/.test(String(toasts[0].opts)),
      'the toast counts the same universe the badge does (4), not the closet size by accident');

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
    t.assert(afterPlan['Map + Compass'] === true,
      'closet rows are packed too when a plan exists — the pack list is the subject');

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
    // The subject is asserted by BEHAVIOUR above (Pack All writes exactly the
    // rows the badge counts), not by a comment: source-text assertions about
    // prose go stale silently and prove nothing when the seam is what moved.
    t.assert(/gearPackChecklistMutation\('packAll'\)/.test(mjsSrc),
      'Pack All routes through the one checklist mutation seam (not a private writer)');
  });

  await tester.group('Pack All registers a GHOST for a packed not-in-closet row', (t) => {
    // The pack's own data cannot re-find a row that was only RENDERED. A
    // NOT-IN-CLOSET gap-fill recommendation has no closet twin and no plan
    // entry, so a checklist key alone leaves NOTHING to draw on the next
    // render: the user packed the row and it vanished, while the progress
    // fraction went on counting it (user report: "packed not-in-closet rows
    // ... vanishing on the next render"). Pack All must write the same ghost
    // the row's own checkbox writes.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1800, weightType: 'carry' }]),
        'td_gear_checklist': JSON.stringify({ Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // The row the LIST drew and the user can see and tick: the mount publishes
    // it, WITH the metadata it painted it from.
    sb.sandbox._setRenderedExtraRows([{ name: 'Speed Bivy', category: 'Sleep', layer: 'bivy' }]);
    const slot = buildMockSlot({ wire: true });
    sb.sandbox.window.mountGearWeightWidget(slot);
    slot._handlers['[data-gw-pack-all]']._handlers.click();

    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Speed Bivy'] === true,
      'precondition: the rendered row is written into the checklist');

    const ghosts = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    const bivy = ghosts['Speed Bivy'];
    t.assert(!!bivy,
      'and it registers a ghost \u2014 otherwise the row is packed in the checklist and nowhere else');
    t.assert(bivy && bivy.layer === 'bivy',
      'the ghost keeps the LAYER the row was painted with, from the published row (got '
        + (bivy && bivy.layer) + ')');
    t.assert(bivy && !!bivy.cat && bivy.cat !== 'Clothing',
      'so its category is resolved rather than seeded with the bare literal (got '
        + (bivy && bivy.cat) + ')');
    t.assert(bivy && typeof bivy.weightType === 'string' && bivy.weightType.length > 0,
      'and it carries a Counts-As, like every other ghost writer');
    // A ghost means "packed and NOT in the closet". Tent is IN the closet, so
    // badging it would be the same lie in the other direction.
    t.assert(!ghosts['Tent'],
      'and an OWNED row packed by the same click is NOT badged not-in-closet');

    // The report was about the NEXT render. This is that render.
    const list = sb.sandbox._getGearItems();
    sb.sandbox._mergeGhostRows(list);
    const names = list.map(function (it) { return it && (it._name || it.name || it.item); });
    t.assert(names.indexOf('Speed Bivy') !== -1,
      'so the next render draws the row again (' + names.join(', ') + ')');

    // And a caller that publishes only a NAME still gets a ghost: the row must
    // not vanish merely because its metadata was not handed over.
    const sbName = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1800 }]),
        'td_gear_checklist': JSON.stringify({ Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbName.sandbox);
    sbName.sandbox._setRenderedExtraRows(['Speed Bivy']);
    const slotName = buildMockSlot({ wire: true });
    sbName.sandbox.window.mountGearWeightWidget(slotName);
    slotName._handlers['[data-gw-pack-all]']._handlers.click();
    const ghostsName = JSON.parse(sbName.storage['td_gear_packed_missing'] || '{}');
    t.assert(!!ghostsName['Speed Bivy'],
      'a name-only publication still registers a ghost \u2014 survival does not depend on metadata');

    // The universe loop ghosts ONE source, and the reason is only visible in
    // MANUAL mode: there the checklist keys ARE the universe, and a ticked row
    // that also has a closet twin arrives as `checklist` rather than `closet`.
    // Blanket-ghosting it would stamp "not in closet" on gear the user owns.
    const sbManual = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1800 }]),
        'td_gear_checklist': JSON.stringify({ Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbManual.sandbox);
    sbManual.sandbox._setRenderedExtraRows([{ name: 'Speed Bivy', category: 'Sleep', layer: 'bivy' }]);
    const slotManual = buildMockSlot({ wire: true });
    sbManual.sandbox.window.mountGearWeightWidget(slotManual);
    slotManual._handlers['[data-gw-pack-all]']._handlers.click();
    const ghostsManual = JSON.parse(sbManual.storage['td_gear_packed_missing'] || '{}');
    t.assert(!ghostsManual['Tent'],
      'an OWNED checklist row is never badged not-in-closet (manual mode, `checklist` source)');
    t.assert(!!ghostsManual['Speed Bivy'],
      'while the RENDERED row beside it still registers its ghost (manual mode)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
