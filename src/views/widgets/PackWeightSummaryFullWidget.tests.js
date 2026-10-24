/**
 * PackWeightSummaryFullWidget.tests.js — inspector Pack Weight panel tests.
 *
 * Coverage:
 *   1. Source check (window mounts + registry registration).
 *   2. Mount renders the re-skimmed panel markup (user request: skin redo —
 *      hero card, stat grid, scale bar, target row, tip chip).
 *   3. Weight math: carry/worn/consumable split + base total + UL target.
 *   4. Over-target: hero shows "Over UL target" + warning tip + scale fill.
 *   5. Under-target: hero shows "Under UL target" + positive tip.
 *   6. Empty pack: no crash, scale at 0.
 *   7. Unmount clears slot.
 *
 * Run:    node src/views/widgets/PackWeightSummaryFullWidget.tests.js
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
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'PackWeightSummaryFullWidget.mjs'), 'utf8');
// Canonical pack-weight aggregation service (GearLogicCore) — injected as REAL
// source, the same way the widget finds it on window.GearLogicCore in the
// shell (module block, loaded before any widget mounts). The widget's inline
// copy of the counting rule was removed (audit O4), so the harness must
// exercise the service the app actually runs.
const gearLogicSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearLogicCore.mjs'), 'utf8');
// GearPackCore is the ghost store's owner and `_ghostRow`'s home. Injected as
// REAL source for the same reason as GearLogicCore above: the widget imports it
// as a module, so a harness that omitted it would leave `_ghostRow` undefined
// and the surrounding try/catch would swallow the whole ghost read — which is
// exactly how five assertions failed before the harness learned about it.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _styleByFingerprint: {},
    _classByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._styleByFingerprint = {}; this._classByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    querySelectorAll(selector) {
      const single = this.querySelector(selector);
      return single ? [single] : [];
    },
    _mkNode(fp) {
      const self = this;
      // Per-fingerprint state shared across querySelector calls — the mount
      // mutates a node's style/classList, then the test re-queries and must
      // see the same mutations (like a real DOM element would).
      if (!self._styleByFingerprint[fp]) self._styleByFingerprint[fp] = {};
      if (!self._classByFingerprint[fp]) self._classByFingerprint[fp] = new Set();
      const style = self._styleByFingerprint[fp];
      const cls = self._classByFingerprint[fp];
      return {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        get style() { return style; },
        addEventListener: function() {},
        classList: {
          add: (n) => cls.add(n),
          remove: (n) => cls.delete(n),
          contains: (n) => cls.has(n),
          toggle: (n, force) => { if (force === undefined) force = !cls.has(n); force ? cls.add(n) : cls.delete(n); },
        },
        insertAdjacentHTML: function(position, html) {
          self._textByFingerprint[fp + '|banner'] = (self._textByFingerprint[fp + '|banner'] || '') + html;
        },
        parentNode: {},
      };
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const store = Object.assign({ td_gear_checklist: '{}' }, opts.localStorage || {});
  const win = {
    console: console,
    localStorage: {
      getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
      setItem: (k, v) => { store[k] = String(v); },
    },
  };
  if (opts.totalList) win.lastApiResult = { totalList: opts.totalList };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  vm.runInContext(stripEsm(gearLogicSrc), sb);
  // Best-effort, like every other Core-injection harness in this tree: a bare
  // sandbox without the pack keys must still mount the widget.
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* see note above */ }
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('PackWeightSummaryFullWidget.mjs: static source check', (t) => {
    // This file is loaded as a MODULE (`import '/js/widgets/PackWeightSummaryFullWidget.mjs'`
    // in index-shell.html), so it CAN import — this assertion used to pin a
    // file that simply had no reason to. It grew one when its private copy of
    // the ghost row started disagreeing with Core's owner about `weightType`,
    // and a second when this card's own buckets started disagreeing with the
    // pack's classifier about what counts as worn. Both names live in Core, so
    // the invariant is still one owner per concern: the allowed import list is
    // spelled out and anything else fails.
    // `gearPackStorageKey` joined the list for the same reason: the card reads
    // the checklist, and which DOCUMENT that is (the trip's or the simulator's)
    // is Core's rule, never a literal here.
    t.assert(!/^\s*import\s+(?!\{ _ghostRow, _rowCountsAs, gearPackPackedExtraRows, gearPackStorageKey \})/m.test(mjsSrc),
      'the only import is Core\'s (`_ghostRow` + `_rowCountsAs` + the packed-published-rows seam + the surface key rule) — one owner each');
    t.assert(/window\.mountPackWeightSummaryFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountPackWeightSummaryFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('PackWeightSummaryFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders the re-skimmed panel markup (user request: skin redo)', (t) => {
    const sb = buildSandbox({ totalList: [] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    // New skin: gradient hero card + stat grid + scale bar + target row.
    t.assert(slot._innerHTML.indexOf('pwf-hero') !== -1, 'renders the hero card (pwf-hero)');
    t.assert(slot._innerHTML.indexOf('pwf-grid') !== -1, 'renders the breakdown stat grid (pwf-grid)');
    t.assert(slot._innerHTML.indexOf('pwf-scale') !== -1, 'renders the UL-target scale bar (pwf-scale)');
    t.assert(slot._innerHTML.indexOf('pwf-target') !== -1, 'renders the UL target row (pwf-target)');
    t.assert(slot._innerHTML.indexOf('pwf-tip') !== -1, 'renders the tip chip (pwf-tip)');
    // Audit O2: this card's number is the TOTAL packed-weight target, while the
    // Gear Weight side card's hero compares the 4.5 kg BASE pack target. Both
    // used to be labelled a bare "UL target" with different numbers, so a user
    // could read two contradictory verdicts. Each surface must now name the
    // quantity it measures.
    t.assert(slot._innerHTML.indexOf('UL total target') !== -1,
      'the target row names the measured quantity (UL total target)');
    t.assert(slot._innerHTML.indexOf('UL target 5.0 kg') === -1
      && !/>\s*UL target\s*</.test(slot._innerHTML),
      'no bare "UL target" label remains on this card (would collide with the 4.5 kg base target)');
    t.assert(/UL_TARGET_GRAMS/.test(mjsSrc),
      'the target number is read from GearLogicCore.UL_TARGET_GRAMS (one home per target)');
    t.assert(/window\.GearLogicCore\.computePackWeightSummary\(items, packed,\s*\{/.test(mjsSrc)
      && /resolveCountsAs:\s*_rowCountsAs/.test(mjsSrc)
      && !/else \(function \(\) \{/.test(mjsSrc),
      'the inline copy of the counting rule is gone, and the service buckets through the pack\'s classifier (service is the only implementation)');
    // All legacy data-bind keys preserved (AT inspector template relies on them).
    for (const key of ['at-insp-pack-weight-total', 'at-insp-pack-weight-badge', 'at-insp-pack-weight-sub',
      'at-insp-pack-carry', 'at-insp-pack-worn', 'at-insp-pack-cons', 'at-insp-pack-base', 'at-insp-pack-target']) {
      t.assert(slot._innerHTML.indexOf('data-bind="' + key + '"') !== -1,
        'preserves data-bind key ' + key);
    }
  });

  await tester.group('weight math: carry/worn/consumable split + UL target', (t) => {
    const totalList = [
      { name: 'Tent', weight: 1500, weightType: 'carry' },
      { name: 'Shoes', weight: 800, markedAsWeightType: '1' },   // worn
      { name: 'Food', weight: 1200, isConsumable: true },        // consumable
      { name: 'Unpacked', weight: 999, weightType: 'carry' },    // not in checklist → skipped
    ];
    const sb = buildSandbox({ totalList, localStorage: { td_gear_checklist: '{"Tent":true,"Shoes":true,"Food":true}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    t.assert(slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent === '1.5 kg',
      'carry = 1.5 kg (got "' + slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-worn"]').textContent === '0.8 kg',
      'worn = 0.8 kg (got "' + slot.querySelector('[data-bind="at-insp-pack-worn"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-cons"]').textContent === '1.2 kg',
      'consumables = 1.2 kg (got "' + slot.querySelector('[data-bind="at-insp-pack-cons"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-base"]').textContent === '3.5 kg',
      'base = 3.5 kg (got "' + slot.querySelector('[data-bind="at-insp-pack-base"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-weight-total"]').textContent === '3.5 kg',
      'hero total = 3.5 kg');
  });

  await tester.group('a WORN and a CONSUMABLE ghost land in their OWN stats', (t) => {
    // The same one-field omission the Weight Breakdown card had, on the surface
    // that shares its reader: this panel rebuilds a packed placeholder from the
    // ghost store, and the rebuild left `weightType` behind, so
    // `computePackWeightSummary` counted every placeholder as CARRY. A ghost is
    // a row the pack built and threw away, and the type recorded at pack time is
    // the only place the answer exists.
    const sb = buildSandbox({
      totalList: [{ name: 'Tent', weight: 1500, weightType: 'carry' }],
      localStorage: {
        td_gear_checklist: '{"Tent":true,"Sun Hoody":true,"Freeze-Dried Meal":true}',
        td_gear_packed_missing: JSON.stringify({
          'Sun Hoody': { cat: 'Clothing', wt: 180, weightType: 'worn' },
          'Freeze-Dried Meal': { cat: 'Cook & Hydration', wt: 320, weightType: 'consumable' },
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    const read = (k) => (slot.querySelector('[data-bind="' + k + '"]') || {}).textContent;
    t.assert(read('at-insp-pack-worn') === '0.2 kg',
      'the WORN ghost adds 180 g to the worn stat (got "' + read('at-insp-pack-worn') + '")');
    t.assert(read('at-insp-pack-cons') === '0.3 kg',
      'the CONSUMABLE ghost adds 320 g to the consumables stat (got "' + read('at-insp-pack-cons') + '")');
    t.assert(read('at-insp-pack-carry') === '1.5 kg',
      'and neither one leaks into carry (got "' + read('at-insp-pack-carry') + '")');
    t.assert(read('at-insp-pack-base') === '2.0 kg',
      'the base total still counts all three (got "' + read('at-insp-pack-base') + '")');
    // The legacy numeric spelling of the same field, on the same reader — a
    // ghost written by an older writer must not land back in carry.
    const legacy = buildSandbox({
      totalList: [{ name: 'Tent', weight: 1500, weightType: 'carry' }],
      localStorage: {
        td_gear_checklist: '{"Tent":true,"Sun Hoody":true}',
        td_gear_packed_missing: JSON.stringify({ 'Sun Hoody': { cat: 'Clothing', wt: 180, markedAsWeightType: '1' } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), legacy.sandbox);
    const legacySlot = buildMockSlot();
    legacy.sandbox.window.mountPackWeightSummaryFull(legacySlot);
    const legacyRead = (k) => (legacySlot.querySelector('[data-bind="' + k + '"]') || {}).textContent;
    t.assert(legacyRead('at-insp-pack-worn') === '0.2 kg',
      'a ghost stored with the legacy markedAsWeightType is still worn (got "' + legacyRead('at-insp-pack-worn') + '")');
  });

  // The reported regression: a PACKED derived row carries no ghost. Pack All
  // deliberately never ghosts the plan-derived rows (a ghost rendered them
  // twice), so the checklist entry plus the mount's PUBLICATION are their only
  // form — and a list built from plan ∪ closet ∪ ghosts left their grams out
  // of every weight stat here while the progress pair beside them counted the
  // rows (user report: packed consumables missing from the Weight Breakdown
  // AND the summary).
  await tester.group('PACKED derived rows (published, no ghost) land in the consumables stat', (t) => {
    const sb = buildSandbox({
      totalList: [{ name: 'Tent', weight: 1500, weightType: 'carry' }],
      localStorage: {
        td_gear_checklist: JSON.stringify({
          Tent: true, 'Water Carry 1.0L': true, 'Food Rations 0.40kg': true, 'Electrolyte Tabs x10': true,
        }),
        td_gear_packed_missing: JSON.stringify({}),
      },
    });
    // Exactly what GearPackWidget publishes after drawing the rows.
    sb.sandbox._setRenderedExtraRows([
      { name: 'Water Carry 1.0L', weight: 1000, weightType: 'consumable', _derivedHydration: true },
      { name: 'Food Rations 0.40kg', weight: 400, weightType: 'consumable', _derivedHydration: true },
      { name: 'Electrolyte Tabs x10', weight: 100, weightType: 'consumable', _derivedHydration: true },
    ]);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    const read = (k) => (slot.querySelector('[data-bind="' + k + '"]') || {}).textContent;
    t.assert(read('at-insp-pack-cons') === '1.5 kg',
      'the three packed derived rows add 1.5 kg to the consumables stat (got "' + read('at-insp-pack-cons') + '")');
    t.assert(read('at-insp-pack-carry') === '1.5 kg',
      'their grams never leak into carry (got "' + read('at-insp-pack-carry') + '")');
    t.assert(read('at-insp-pack-base') === '3.0 kg',
      'the base total counts them (got "' + read('at-insp-pack-base') + '")');
  });

  await tester.group('over-target: hero warns + tip + scale fill', (t) => {
    const totalList = [
      { name: 'Tent', weight: 4000, weightType: 'carry' },
      { name: 'Stove', weight: 1500, weightType: 'carry' },
    ];
    const sb = buildSandbox({ totalList, localStorage: { td_gear_checklist: '{"Tent":true,"Stove":true}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    t.assert(slot.querySelector('[data-bind="at-insp-pack-weight-sub"]').textContent === 'Over UL target',
      'sub reads Over UL target (got "' + slot.querySelector('[data-bind="at-insp-pack-weight-sub"]').textContent + '")');
    const hero = slot.querySelector('[data-bind="at-insp-pack-hero"]');
    t.assert(hero.classList.contains('is-over'), 'hero card carries the is-over tone');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-tip"]').style.display === 'flex',
      'warning tip is visible when over target');
    const scale = slot.querySelector('[data-bind="at-insp-pack-scale"]');
    t.assert(scale.style.width === '100%', 'scale fill clamps at 100% (got "' + scale.style.width + '")');
  });

  await tester.group('under-target: hero ok + positive tip', (t) => {
    const totalList = [
      { name: 'Tent', weight: 2000, weightType: 'carry' },
    ];
    const sb = buildSandbox({ totalList, localStorage: { td_gear_checklist: '{"Tent":true}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    t.assert(slot.querySelector('[data-bind="at-insp-pack-weight-sub"]').textContent === 'Under UL target',
      'sub reads Under UL target (got "' + slot.querySelector('[data-bind="at-insp-pack-weight-sub"]').textContent + '")');
    const hero = slot.querySelector('[data-bind="at-insp-pack-hero"]');
    t.assert(!hero.classList.contains('is-over'), 'hero card does NOT carry is-over when under target');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-tip"]').style.display === 'flex',
      'positive tip is visible when under target');
  });

  await tester.group('empty pack: no crash, scale at 0', (t) => {
    const sb = buildSandbox({ totalList: [] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    t.assert(slot.querySelector('[data-bind="at-insp-pack-weight-total"]').textContent === '0.0 kg',
      'empty pack total = 0.0 kg (got "' + slot.querySelector('[data-bind="at-insp-pack-weight-total"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-scale"]').style.width === '0%',
      'empty pack scale stays at 0%');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({ totalList: [] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    sb.sandbox.window.unmountPackWeightSummaryFull(slot);
    t.assert(slot._innerHTML === '', 'unmount empties the slot');
  });

  await tester.group('Active Trip (no plan cache): falls back to the owned gear closet', (t) => {
    // User report class: on the Active Trip the plan cache is null
    // (window.lastApiResult = null), and this panel used to report an EMPTY
    // pack (0.0 kg on every stat) while the Gear Weight card BESIDE it
    // listed the closet's real numbers.
    // The item set must mirror that card: planned list ∪ owned closet ∪
    // ghost-packed rows.
    const sb = buildSandbox({
      localStorage: {
        'td_gear_checklist': '{"Tent":true}',
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', weight: 2000, weightType: 'carry' },
          { name: 'Quilt', weight: 700, weightType: 'carry' },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    t.assert(slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent === '2.0 kg',
      'carry reads the packed closet item (got "' + slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-weight-total"]').textContent === '2.0 kg',
      'hero total is the packed closet weight, not 0.0 kg (got "' + slot.querySelector('[data-bind="at-insp-pack-weight-total"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-weight-sub"]').textContent === 'Under UL target',
      'hero still evaluates the UL target against the resolved list');
  });

  await tester.group('ghost-packed rows still count for the weight breakdown', (t) => {
    // A NOT-IN-CLOSET item packed for speed exists ONLY in the ghost map —
    // the pack / weight surfaces inject it, so this panel must too.
    const sb = buildSandbox({
      localStorage: {
        'td_gear_checklist': '{"Active Baselayer / Sun Hoody":true}',
        'td_gear_packed_missing': JSON.stringify({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    // 150 g → _fmtKg rounds to one decimal (0.1 kg); the point is that the
    // ghost row is IN the list at all (it used to render 0.0 kg).
    //
    // It lands in WORN, not CARRY: an active baselayer is worn, and this card
    // now buckets through the pack's classifier instead of reading the ghost's
    // empty `weightType` as a declaration of carry. The assertion used to pin
    // the carry bucket, which pinned the defect — it was asserting that a
    // garment you have on counts against the weight in your sack.
    t.assert(slot.querySelector('[data-bind="at-insp-pack-worn"]').textContent === '0.1 kg',
      'a ghost-packed worn garment counts in the WORN bucket (got "' + slot.querySelector('[data-bind="at-insp-pack-worn"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent === '0.0 kg',
      '…and none of it inflates CARRY (got "' + slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-weight-total"]').textContent === '0.1 kg',
      '…while the total still counts it, so no weight is lost from the pack');
  });

  await tester.group('a ghost-packed CARRY item still counts as carry', (t) => {
    // The other half of the pair above: the classifier must not turn every
    // ghost into worn gear. A cook pot is carried whatever the ghost says.
    const sb = buildSandbox({
      localStorage: {
        'td_gear_checklist': '{"UL Cook Pot":true}',
        'td_gear_packed_missing': JSON.stringify({ 'UL Cook Pot': { cat: 'Cook & Hydration', wt: 120 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryFull(slot);
    t.assert(slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent === '0.1 kg',
      'a ghost-packed cook pot counts as CARRY (got "' + slot.querySelector('[data-bind="at-insp-pack-carry"]').textContent + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-pack-worn"]').textContent === '0.0 kg',
      '…and not as worn (got "' + slot.querySelector('[data-bind="at-insp-pack-worn"]').textContent + '")');
  });

  return tester.report();
}

// ── Entry point ─────────────────────────────────────────────────────────
runTests()
  .then(ok => process.exit(ok ? 0 : 1))
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });
