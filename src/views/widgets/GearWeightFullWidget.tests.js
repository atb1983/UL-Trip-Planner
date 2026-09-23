/**
 * GearWeightFullWidget.tests.js — the Gear Weight inspector panel.
 * ==================================================================
 *
 * REGRESSION (one seam): the panel read `window.lastApiResult.totalList` alone
 * for its per-item breakdown, so during an Active Trip — where the plan cache is
 * nulled — a fully packed pack rendered "No packed gear" beside a side card that
 * listed its items (the G4 defect, one surface over). Its packed lookup was also
 * a raw name compare (audit O4), so a checklist key carrying an emoji read as
 * unpacked here while the checklist row showed ticked, and its "N packed" label
 * was this list's own length rather than the checklist pair.
 *
 * The panel now resolves the canonical pack list (GearPackCore._getGearItems),
 * asks packed state through the canonical normalized index (_packedKeyHas), and
 * states its completion number from the ONE seam
 * (gearPackChecklistProgress) — no gear count on its own tally.
 *
 * Run:    node src/views/widgets/GearWeightFullWidget.tests.js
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
const SERVICES_DIR = path.join(__dirname, '..', '..', 'services');
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightFullWidget.mjs'), 'utf8');
// The panel imports GearPackCore's list/packed/pair seams as real ESM; the
// sandbox strips the import and injects the REAL module source so the names
// resolve as sandbox globals. GearLogicCore owns the weight aggregation (the
// panel reads it off window.GearLogicCore) and installs its own bridge.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
const gearLogicSrc = fs.readFileSync(path.join(SERVICES_DIR, 'GearLogicCore.mjs'), 'utf8');

function buildMockSlot() {
  return {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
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
  // GearLogicCore installs its own `window.GearLogicCore` bridge when the
  // source runs, so the staging order below is all that matters.
  try { vm.runInContext(stripEsm(gearLogicSrc), sb); } catch (e) { /* best-effort */ }
  return { sandbox: sb, storage: storage };
}

/** The per-item rows the panel rendered (names only). */
function rowsOf(html) {
  const out = [];
  const re = /<span class="at-insp-wt-name">([^<]*)<\/span>/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}
/** The section's "N packed" label. */
function packedCountOf(html) {
  const m = /at-insp-wt-count">([^<]*)</.exec(html);
  return m ? m[1].trim() : null;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearWeightFullWidget.mjs: one seam for list, lookup and count', (t) => {
    t.assert(/import \{[^}]*_getGearItems[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical pack list');
    t.assert(/import \{[^}]*_packedKeyHas[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical packed lookup');
    t.assert(/import \{[^}]*gearPackChecklistProgress[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical pair');
    t.assert(!/packed\[dName\] !== true/.test(mjsSrc),
      'the raw packed-name lookup is gone');
  });

  await tester.group('list: the canonical pack list (the closet, on the Active Trip)', (t) => {
    // No plan cache at all — the Active Trip — with a packed closet item.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800, weightType: 'carry' },
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450, weightType: 'carry' },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Tent': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightFull(slot);
    const html = slot._innerHTML;

    t.assert(html.indexOf('No packed gear') === -1,
      'a packed closet item no longer renders the empty state');
    t.assert(rowsOf(html).indexOf('Tent') !== -1,
      'the packed closet item is listed (got ' + JSON.stringify(rowsOf(html)) + ')');
    t.assert(rowsOf(html).indexOf('Puffy Jacket') === -1,
      'and the unpacked one is not (the list is packed rows only)');
    t.assert(packedCountOf(html) === '1',
      'the section states the checklist pair\'s packed side (got ' + packedCountOf(html) + ')');
  });

  await tester.group('lookup: the normalized index decides (audit O4)', (t) => {
    // The checklist key carries an emoji; the closet row does not.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450, weightType: 'carry' },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightFull(slot);
    t.assert(rowsOf(slot._innerHTML).indexOf('Puffy Jacket') !== -1,
      'the emoji twin reads as packed (got ' + JSON.stringify(rowsOf(slot._innerHTML)) + ')');
    t.assert(packedCountOf(slot._innerHTML) === '1',
      'and the count follows (got ' + packedCountOf(slot._innerHTML) + ')');
  });

  await tester.group('count: the seam, not this panel\'s row list', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800, weightType: 'carry' },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Tent': true }),
      },
    });
    // A distinct pair proves the label cannot be the rendered row count (1).
    sb.sandbox.gearPackChecklistProgress = function () { return { packed: 5, total: 9, pct: 56 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightFull(slot);
    t.assert(packedCountOf(slot._innerHTML) === '5',
      'the section states the canonical packed count (got ' + packedCountOf(slot._innerHTML) + ')');
  });

  await tester.group('nothing packed: the honest empty state', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800, weightType: 'carry' },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Tent': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightFull(slot);
    t.assert(rowsOf(slot._innerHTML).length === 0, 'no packed rows are listed');
    t.assert(slot._innerHTML.indexOf('No packed gear') !== -1,
      'and the empty state names what to do');
    t.assert(packedCountOf(slot._innerHTML) === '0', 'the count reads 0, not a vacant pair');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
