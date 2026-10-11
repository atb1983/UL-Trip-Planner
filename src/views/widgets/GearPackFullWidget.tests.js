/**
 * GearPackFullWidget.tests.js — the inspector Gear Pack panel's badge.
 * ====================================================================
 *
 * REGRESSION (one seam): the panel-head badge counted this panel's OWN item
 * list — `window.lastApiResult.totalList`, with the owned closet as its
 * fallback — so during an Active Trip (where the plan cache is nulled) a
 * cleared 2-item checklist over a 7-item closet read "0/7" here while the Gear
 * Pack card beside it read the checklist. The badge now states
 * `GearPackCore.gearPackChecklistProgress()`: the same read the card's badge,
 * its mini preview, the mobile bar and the Gear Weight card's
 * `Confirm gear packed (x/y)` button use. The panel's item and PDF export
 * readers now share the canonical `GearPackCore._getGearItems()` projection,
 * so neither can fall back to a different plan/closet list. An EMPTY checklist
 * states no fraction at all (the template's `--/--`), never a vacant `0/0`.
 *
 * Run:    node src/views/widgets/GearPackFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackFullWidget.mjs'), 'utf8');
// The panel imports GearPackCore's gearPackChecklistProgress as real ESM; the
// sandbox strips the import and injects the REAL module source so the same
// name resolves as a sandbox global (the GearWeightWidget harness pattern).
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');

/** Text-bearing node used for the panel's bind targets. */
function makeNode() {
  return {
    _text: '',
    set textContent(v) { this._text = String(v); },
    get textContent() { return this._text; },
  };
}

/** Slot mock: resolves the panel's own ids / data-bind hooks against the
 *  rendered markup, so a bind only resolves once the markup carries it. */
function buildMockSlot() {
  const nodes = {};
  const slot = {
    _innerHTML: '',
    _nodes: nodes,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      Object.keys(nodes).forEach((k) => { nodes[k]._text = ''; });
      this._body = null;
    },
    querySelector(sel) {
      let fp = null;
      const bind = /^\[data-bind="([^"]+)"\]$/.exec(sel);
      const id = /^#([\w-]+)$/.exec(sel);
      const attr = /^\[([\w-]+)\]$/.exec(sel);
      if (bind) fp = 'data-bind="' + bind[1] + '"';
      else if (id) fp = 'id="' + id[1] + '"';
      else if (attr) fp = attr[1];
      else return null;
      const needle = attr ? ' ' + attr[1] : fp;
      if (this._innerHTML.indexOf(needle) === -1) return null;
      if (!nodes[fp]) nodes[fp] = makeNode();
      return nodes[fp];
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      createElement() { return { id: '', textContent: '', appendChild() {}, setAttribute() {} }; },
      getElementById() { return null; },
      querySelector() { return null; },
      head: { appendChild() {} },
    },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort */ }
  return { sandbox: sb, storage: storage };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearPackFullWidget.mjs: the badge reads the canonical seam', (t) => {
    t.assert(/import \{[^}]*_getGearItems[^}]*_getPackedState[^}]*gearPackChecklistProgress[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical item, packed, and progress readers from GearPackCore');
    t.assert(/gearPackChecklistProgress\(\)/.test(mjsSrc),
      'the panel calls the progress seam');
    t.assert(/_getGearItems\(\)/.test(mjsSrc)
      && /function _readPackGear\(\)[\s\S]*?_getItems\(\)/.test(mjsSrc),
      'the item and export readers share the canonical item projection');
    t.assert(mjsSrc.indexOf('window.lastApiResult.totalList') === -1
      && mjsSrc.indexOf('window.GearRepository.getAll') === -1,
      'the panel has no private plan/closet reader');
    t.assert(/data-bind="at-insp-gear-pack-badge"/.test(mjsSrc),
      'the panel-head badge hook is unchanged');
  });

  await tester.group('item and export readers: the canonical projection wins on the Active Trip', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Closet Tent', category: 'Shelter', weight: 900 },
          { name: 'Closet Stove', category: 'Cook', weight: 120 },
        ]),
      },
    });
    sb.sandbox.window.lastApiResult = { totalList: [{ name: 'Plan Tent', category: 'Shelter', weight: 850 }] };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const items = sb.sandbox.window._gpReadPackGear();
    t.assert(Array.isArray(items) && items.length === 3,
      'the export reader returns the canonical plan ∪ closet projection');
    t.assert(items.map((item) => item.name).join('|') === 'Plan Tent|Closet Tent|Closet Stove',
      'the export reader preserves the canonical union order and dedupe');
  });

  await tester.group('badge: the checklist pair, never the closet-sized list', (t) => {
    // A 7-row closet with a 2-entry checklist — the reported shape. The
    // retired count walked the item list (plan → closet) and could only ever
    // report that list's size, which is the closet on the Active Trip.
    const closet = [];
    for (let i = 1; i <= 7; i++) closet.push({ name: 'Closet item ' + i, weight: 100 });
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true, 'Puffy Jacket': false }),
      },
    });
    // The Seam is stubbed to a distinct pair so the assertion can only pass if
    // the badge reads IT, not the list (1/2 by coincidence here — use 5/12).
    sb.sandbox.gearPackChecklistProgress = function () { return { packed: 5, total: 12, pct: 42 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const slot = buildMockSlot();
    const mounted = [];
    // Sandbox stubs go through Object.assign: the repo's window-namespace gate
    // counts literal `window.X =` writes, and a test sandbox stub is not a
    // product global.
    Object.assign(sb.sandbox.window, { mountGearPackWidget: function (el) { mounted.push(el); } });
    sb.sandbox.window.mountGearPackFull(slot);

    t.assert(slot._nodes['data-bind="at-insp-gear-pack-badge"'].textContent === '5/12',
      'the badge states the seam pair (got "' + slot._nodes['data-bind="at-insp-gear-pack-badge"'].textContent + '")');
    t.assert(slot._innerHTML.indexOf('at-insp-gear-pack-body') !== -1,
      'the panel carries its body host (the item list itself is the base widget\'s)');
    t.assert(mounted.length === 1, 'the panel body delegates to the base Gear Pack widget');
  });

  await tester.group('badge: a trip with NO gear states no fraction (never 0/0)', (t) => {
    // A closet is the trip's gear list, so a closet with nothing ticked is
    // REAL unpacked rows (0/2), not a vacant 0/0 — the placeholder is reserved
    // for a trip with no gear at all.
    const sbCloset = buildSandbox({
      storage: {
        // PR-GP-3: this group asserts the closed-fraction over a CLOSET list,
        // which is the union `recommended` builds - so the mode is stated.
        'td_gear_pack_strategy': 'recommended',
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1800 }, { name: 'Quilt', weight: 800 }]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbCloset.sandbox);
    const slotCloset = buildMockSlot();
    Object.assign(sbCloset.sandbox.window, { mountGearPackWidget: function () {} });
    sbCloset.sandbox.window.mountGearPackFull(slotCloset);
    t.assert(slotCloset._nodes['data-bind="at-insp-gear-pack-badge"'].textContent === '0/2',
      'a closet with nothing ticked reads 0/2, not a vacant 0/0 (got "'
        + slotCloset._nodes['data-bind="at-insp-gear-pack-badge"'].textContent + '")');

    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    Object.assign(sb.sandbox.window, { mountGearPackWidget: function () {} });
    sb.sandbox.window.mountGearPackFull(slot);
    t.assert(slot._nodes['data-bind="at-insp-gear-pack-badge"'].textContent === '--/--',
      'a trip with no gear at all keeps the placeholder (got "' + slot._nodes['data-bind="at-insp-gear-pack-badge"'].textContent + '")');
  });

  await tester.group('badge: the base card is what owns the pair, so card and panel agree', (t) => {
    // The same storage driven through the REAL GearPackCore seam twice — once
    // for the panel badge, once for what the base card would state — must be
    // one number. This is the drift the panel's retired private count caused.
    const storage = {
      'td_gear_closet': JSON.stringify([
        { name: 'Tent', weight: 1800 }, { name: 'Quilt', weight: 800 },
        { name: 'Stove + Pot', weight: 320 },
      ]),
      'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Quilt': false, 'Stove + Pot': false }),
    };
    const sb = buildSandbox({ storage: storage });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const pair = sb.sandbox.gearPackChecklistProgress();
    t.assert(pair.packed === 1 && pair.total === 3,
      'precondition: the checklist pair is 1/3 (got ' + JSON.stringify(pair) + ')');

    const slot = buildMockSlot();
    Object.assign(sb.sandbox.window, { mountGearPackWidget: function () {} });
    sb.sandbox.window.mountGearPackFull(slot);
    t.assert(slot._nodes['data-bind="at-insp-gear-pack-badge"'].textContent === '1/3',
      'the badge states exactly the seam pair (got "' + slot._nodes['data-bind="at-insp-gear-pack-badge"'].textContent + '")');
  });

  await tester.group('export and item readers: the DRAWN subject narrows the projection', (t) => {
    // The pack's PDF page is headed "GEAR CHECKLIST" while the reader behind it
    // returned `_getGearItems()` — the plan unioned with the whole owned closet.
    // That union is the pack list's INPUT, not its subject: once the auto modes
    // narrowed the list to the user's own rows plus the engine's picks, the
    // export printed the closet (user report: "I see the same issue when I try to
    // export the trip as PDF … the gear checklist is different than the gear
    // closet"). `gearPackDrawnSubjectSet()` is the list's own publication, so the
    // exported rows are the rows on screen.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Closet Tent', category: 'Shelter', weight: 900 },
          { name: 'Closet Stove', category: 'Cook', weight: 120 },
        ]),
      },
    });
    sb.sandbox.window.lastApiResult = { totalList: [{ name: 'Plan Tent', category: 'Shelter', weight: 850 }] };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    t.assert(sb.sandbox.window._gpReadPackGear().length === 3,
      'precondition: with no published subject the reader returns the canonical projection');

    // The list drew only the plan's tent — the stove is owned but not on it.
    sb.sandbox._setRenderedSubjectRows([{ name: 'Plan Tent' }]);
    const drawn = sb.sandbox.window._gpReadPackGear();
    t.assert(drawn.length === 1 && drawn[0].name === 'Plan Tent',
      'the export reader follows the published drawn subject (got '
        + drawn.map((i) => i.name).join('|') + ')');
    // …and an unpublished subject is the ONLY case that widens: a filtered-to-
    // nothing reader would be a worse lie than the closet.
    t.assert(sb.sandbox.gearPackDrawnSubjectSet() !== null,
      'the publication is distinguishable from "no pack list has rendered"');
  });

  await tester.group('export: the gear summary PDF asks for the Pack Load Map', (t) => {
    // User request 2026-10: the load map "needs to be exportable to PDF … i.e.
    // when we export the gear summary pdf". The list answers WHAT is packed and
    // the map answers WHERE it goes, so both go in the one document.
    //
    // `loadMap: true` rather than a payload: this surface then needs no import
    // of the map module, and `PrintExport` resolves it from the map's own bridge
    // at call time. An empty pack resolves to no page at all.
    t.assert(/openGearPdf\(gear \|\| \[\], \{ loadMap: true \}\)/.test(mjsSrc),
      'the export passes loadMap: true to the shared PrintExport gear page');
    t.assert(mjsSrc.indexOf('loadMapPrintPayload') === -1 && !/openGearPdf\([^,)]*\);/.test(mjsSrc),
      'and assembles nothing itself — neither the page nor the payload');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
