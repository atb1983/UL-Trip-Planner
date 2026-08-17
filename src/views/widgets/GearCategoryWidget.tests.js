/**
 * GearCategoryWidget.tests.js — Per-Category Summary side card tests.
 *
 * Coverage:
 *   1. Static source check (imports the canonical ghost reader from
 *      GearPackCore, window attach, registry register).
 *   2. Regression: _getPacked exists — mount previously threw a
 *      ReferenceError (calling an undefined _getPacked), which
 *      atMountGearSideWidgets swallowed and left the side card blank.
 *   3. Mount renders the card + per-category rows with packed counts.
 *   4. Packed counts read from td_gear_checklist.
 *   5. Ghost-packed items are injected into the distribution (a ghost-only
 *      pack shows its categories + warns instead of "No gear data").
 *   6. No-crash mount with no storage / no gear data (empty state).
 *
 * Run:    node src/views/widgets/GearCategoryWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearCategoryWidget.mjs'), 'utf8');
// GearPackCore.mjs is the canonical ghost-map reader (single source of truth
// shared with the Gear Pack widget + Weight Breakdown card); the sandbox
// injects the stripped source so the widget's import resolves in tests.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');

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
      querySelector() { return null; },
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

  await tester.group('GearCategoryWidget.mjs: static source check', (t) => {
    t.assert(/import \{[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical ghost reader from /js/widgets/GearPackCore.mjs');
    t.assert(/window\.mountGearCategoryWidget\s*=/.test(mjsSrc), 'mount attached to window');
    t.assert(/window\.unmountGearCategoryWidget\s*=/.test(mjsSrc), 'unmount attached to window');
    t.assert(/WidgetRegistry\.register\('GearCategory'/.test(mjsSrc), 'registry registration');
    t.assert(/td_gear_packed_missing/.test(coreSrc),
      'the canonical ghost-packed map reader (td_gear_packed_missing) lives in GearPackCore');
    t.assert(mjsSrc.indexOf('function _getGhostPacked') === -1,
      'the ghost reader is NOT duplicated in the widget (single source of truth)');
    // Reskin (user request): hover-reactive styles + reduced-motion guard.
    t.assert(/\.gc-row:hover/.test(mjsSrc) && /\.gc-card:hover/.test(mjsSrc),
      'rows and card are reactive to hover');
    t.assert(/--gc-c/.test(mjsSrc), 'rows carry their own --gc-c hue for hover effects');
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc),
      'CSS has a @media prefers-reduced-motion block');
  });

  await tester.group('regression: _getPacked exists so mount does not throw (blank-card fix)', (t) => {
    t.assert(/function _getPacked\(/.test(mjsSrc),
      '_getPacked helper is defined (mount previously threw ReferenceError)');
    t.assert(/td_gear_checklist/.test(mjsSrc),
      '_getPacked reads the canonical checklist key');
    // The mount must not throw with real-ish gear + checklist data.
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
          { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450, weightType: 'worn' },
          { name: 'Stove', category: 'Cook', weight: 300, weightType: 'carry' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Puffy Jacket': true }) },
    });
    let threw = false;
    try {
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearCategoryWidget(slot);
    } catch (err) {
      threw = true;
      t.assert(false, 'mount threw: ' + err.message);
    }
    t.assert(!threw, 'mount completes without throwing');
  });

  await tester.group('mount renders card + per-category rows with packed counts', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
          { name: 'Quilt', category: 'Sleep', weight: 580, weightType: 'carry' },
          { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450, weightType: 'worn' },
          { name: 'Stove', category: 'Cook', weight: 300, weightType: 'carry' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Puffy Jacket': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Category Distribution') !== -1, 'renders the card title');
    t.assert(html.indexOf('gc-card') !== -1, 'renders the gc-card wrapper');
    t.assert(html.indexOf('Sleep') !== -1 && html.indexOf('Cook') !== -1, 'renders category rows');
    t.assert(html.indexOf('1/2') !== -1, 'Sleep shows 1 of 2 packed (Tent packed)');
    t.assert(html.indexOf('1/1') !== -1, 'Clothing shows 1 of 1 packed');
    t.assert(html.indexOf('0/1') !== -1, 'Cook shows 0 of 1 packed');
  });

  await tester.group('nothing packed → chips warn in amber (sync with the confirm CTA warn-empty)', (t) => {
    // Gear present but NOTHING packed → the SAME warning state as the Gear
    // Pack's confirm bar (gp-confirm-wrap.warn-empty): 0/n chips turn amber
    // and the card carries the gc-warn state.
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
          { name: 'Stove', category: 'Cook', weight: 300, weightType: 'carry' },
        ],
      },
      storage: {}, // nothing packed
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('gc-warn') !== -1, 'card carries the gc-warn state');
    t.assert(html.indexOf('gc-count-chip warn') !== -1 && html.indexOf('0/1') !== -1,
      '0/n chips warn in amber when nothing is packed');

    // Contrast: a packed item drops the warning.
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearCategoryWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gc-warn') === -1 && slot2._innerHTML.indexOf('warn') === -1,
      'packed item → no amber warning chips');
  });

  await tester.group('ghost-packed items are injected into the distribution (ghost-only pack)', (t) => {
    // Audit catch: the card ignored td_gear_packed_missing, so a pack made
    // entirely of NOT-IN-CLOSET ghosts rendered "No gear data" (no warning)
    // while the Weight Breakdown card right below it warned correctly. Ghosts
    // now inject as _ghost rows carrying their pack category.
    const sb = buildSandbox({
      // No totalList / GearRepository / closet — a ghost-only pack.
      storage: {
        'td_gear_packed_missing': JSON.stringify({
          'Winter Gas Mix': { cat: 'Cook & Hydration', wt: 230 },
          'Down Parka': { cat: 'Clothing 🧥', wt: 450 },
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('No gear data') === -1, 'ghost-only pack no longer renders the empty state');
    t.assert(html.indexOf('Cook &amp; Hydration') !== -1, 'ghost lands in its pack category (Cook & Hydration)');
    t.assert(html.indexOf('Clothing') !== -1, 'ghost lands in its pack category (Clothing)');
    t.assert(html.indexOf('gc-warn') !== -1, 'ghost-only pack with nothing checked warns in amber');

    // Ghost backed by a REAL row is deduped (not double-counted).
    const sb2 = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Down Parka', category: 'Clothing 🧥', weight: 450, weightType: 'carry' }],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearCategoryWidget(slot2);
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('1/1') !== -1 && html2.indexOf('2/1') === -1,
      'ghost matching a real row is not double-counted');
  });

  await tester.group('mount is a no-crash empty state without gear data', (t) => {
    const sb = buildSandbox();
    let threw = false;
    try {
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearCategoryWidget(slot);
      t.assert(slot._innerHTML.indexOf('No gear data') !== -1, 'renders the empty state');
    } catch (err) {
      threw = true;
      t.assert(false, 'mount threw on empty data: ' + err.message);
    }
    t.assert(!threw, 'mount completes without throwing on empty data');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
