/**
 * js/gear-exporter.tests.js — unit tests for the shared Gear Closet exporter
 * (window.GearExporter).
 *
 * Covers: overlay markup (summary + format chips), format wiring, the guarded
 * entry, and the i18n contract. The CSV/PDF/JPG byte builders are exercised
 * structurally (they delegate to globalExportGearLibraryToCsv / the browser
 * print window / canvas), matching how route-exporter is tested.
 *
 * Run: node js/gear-exporter.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

// A fake DOM element good enough for the overlay render/bind paths.
function fakeEl() {
  const children = [];
  const el = {
    _children: children,
    parentNode: { removeChild() {} },
    style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    setAttribute() {},
    addEventListener() {},
    querySelector(sel) {
      const map = {
        '#sr-export-cancel': { addEventListener() {} },
        '#sr-export-go': { addEventListener() {} }
      };
      return map[sel] || null;
    },
    querySelectorAll(sel) { return []; },
    appendChild(child) { children.push(child); return child; },
    firstElementChild: { set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html; } },
  };
  el.parentNode = { removeChild() {} };
  return el;
}

function makeContainer() {
  const c = {
    _children: [],
    appendChild(child) { this._children.push(child); return child; },
    querySelector(sel) { if (sel === '.sr-export-overlay') return null; return null; },
    querySelectorAll() { return []; }
  };
  return c;
}

function loadExporter(opts) {
  const src = fs.readFileSync(path.join(__dirname, 'gear-exporter.mjs'), 'utf8');
  opts = opts || {};
  const UH = {
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#39;'),
    t: (k, fb) => fb || k,
    toast: opts.toast || function () {}
  };
  const win = {
    RouteUiHelpers: UH,
    globalExportGearLibraryToCsv: opts.csvFn || undefined
  };
  const sb = {
    console: console,
    window: win,
    module: { exports: {} },
    document: {
      createElement: function () { return fakeEl(); },
      body: { querySelector() { return null; }, appendChild() {} }
    },
    navigator: {},
    TextEncoder: typeof TextEncoder !== 'undefined' ? TextEncoder : undefined,
    Image: opts.Image
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return { exporter: win.GearExporter, win: win, UH: UH };
}

function sampleItems() {
  return [
    { name: 'Osprey Aether 60', brand: 'Osprey', category: 'Essentials 🧭', subcategory: ['Essentials 🧭>Pack'], weight: 2100, quantity: 1, markedAsWeightType: 0, isBackpack: true, capacityL: 60 },
    { name: 'Down Sleeping Bag', brand: 'Marmot', category: 'Sleep 🛏️', weight: 950, quantity: 1, markedAsWeightType: 0 },
    { name: 'Hiking Pants', brand: 'Zpacks', category: 'Clothing 🧥', weight: 350, quantity: 1, markedAsWeightType: 1 },
    { name: 'Fuel Canister', brand: '', category: 'Cook & Hydration 🍳', weight: 230, quantity: 2, markedAsWeightType: 2 }
  ];
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearExporter: source contract (plain module, window attach)', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'gear-exporter.mjs'), 'utf8');
    t.assert(!/^\s*import\s+/m.test(src), 'no import statements (classic module script)');
    t.assert(!/^\s*export\s+/m.test(src), 'no export statements (uses window attach)');
    t.assert(/window\.GearExporter\s*=/.test(src), 'window.GearExporter attached');
    t.assert(/var GearExporter = \{ start: start \}/.test(src), 'exposes GearExporter.start');
    t.assert(/function start\(items, opts\)/.test(src), 'start(items, opts) entry exists');
    t.assert(/\.sr-export-overlay/.test(src), 'reuses the shared sr-export-* overlay classes');
  });

  await tester.group('GearExporter: overlay summary + format picker', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'gear-exporter.mjs'), 'utf8');
    ['csv', 'pdf', 'jpg'].forEach((fmt) => {
      t.assert(new RegExp("'" + fmt + "'").test(src), "'" + fmt + "' present in the format list");
    });
    t.assert(/FORMATS = \['csv', 'pdf', 'jpg'\]/.test(src),
      'FORMATS catalog lists CSV · PDF · JPG');
    t.assert(/data-export-format=/.test(src), 'format chips carry data-export-format');
    // Summary stat rows each carry an icon (aria-hidden) + a panel.gear.export key.
    // The floor follows the list: the card renders three stat rows (count,
    // categories, weight) after the weight-type split and the backpack count
    // were removed, so `>= 3` is the same claim it always was — every row that
    // IS rendered carries an icon. It was `>= 5` because five rows existed.
    t.assert(/sr-export-stat-ico\" aria-hidden=\"true\"/.test(src)
      && (src.match(/ico: '/g) || []).length >= 3,
      'every export summary stat carries an aria-hidden icon');
    // The card states what the user is about to GET (count, categories, weight).
    // The "Weight types" split and the backpack count were removed as internal
    // bookkeeping with no decision behind them (user request: "no useful info
    // for the user"), so their keys are no longer rendered here.
    ['items', 'categories', 'totalWeight'].forEach((k) => {
      t.assert(src.indexOf("'panel.gear.export." + k + "'") !== -1, 'summary uses panel.gear.export.' + k);
    });
  });

  /* The CSV builder used to be DELEGATED to `window.globalExportGearLibraryToCsv`,
     which is installed by `src/components/gearClosetData.mjs` — a file included
     ONLY inside the classic `AllGearManager.html` and absent from the built output
     entirely. The Gear Closet PANEL is an ESM module, so the delegate was usually
     missing: `_buildCsv` returned false and the export toasted "Nothing to
     export" on top of "Gear export unavailable" (user report: it reported nothing
     to export with 41 items on screen). The exporter now OWNS the column contract
     and needs no global — so this group pins the REPLACEMENT contract, not the
     delegation it replaced. Asserting the old call would now be asserting the
     bug. */
  await tester.group('GearExporter: CSV is built HERE, from the dialog items, with no missing global', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'gear-exporter.mjs'), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    t.assert(!/window\.globalExportGearLibraryToCsv\s*\(/.test(code),
      'the build no longer CALLS the global that the classic include never installs');
    t.assert(/_csvFor\(/.test(code), 'the CSV is built by the exporter\u2019s own _csvFor');
    /* The items come from the DIALOG payload (`f.items`), threaded into the
       builder as a parameter. Asserting the literal `f.items` AT the call site
       pinned a local variable name; the contract is that the data enters through
       the `items` argument and that nothing RE-FETCHES a list here. */
    t.assert(/function _csvFor\(items\)/.test(code) && /_csvFor\(items\)/.test(code),
      'the builder takes the items as an argument and is called with them');
    t.assert(/f\s*&&\s*Array\.isArray\(f\.items\)/.test(code),
      'those items are the DIALOG\u2019s own — read off the payload, never re-fetched');
    t.assert(!/getGearCloset|agm\.get|loadItems|fetchItems/.test(code),
      'and the CSV path does not reach back for a second list');
    /* And the column list is the INTERCHANGE contract with the classic builder:
       a CSV from either side has to survive a round-trip import, so the headers
       are pinned rather than derived. */
    t.assert(/'markedAsWeightType'/.test(code) && /'isBackpack'/.test(code)
      && /'capacityL'/.test(code) && /'comfortWeightG'/.test(code),
      'the backpack + weight-type columns are kept, so a round-trip import still reads');
  });

  await tester.group('GearExporter: PDF print-window + JPG canvas builders exist', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'gear-exporter.mjs'), 'utf8');
    t.assert(/window\.open\('\', '_blank'\)/.test(src) && /w\.print\(\)/.test(src),
      'PDF is a print-window report (like the route PDF flow)');
    t.assert(/getContext\('2d'\)/.test(src) && /toDataURL\('image\/jpeg'/.test(src),
      'JPG is a real canvas render → JPEG download');
    t.assert(/\.name|it\.name/.test(src) && /it\.category/.test(src),
      'both builders read the real item fields (nothing fabricated)');
  });

  await tester.group('GearExporter: guarded entry (no items → nothing crashes)', (t) => {
    const toasts = [];
    const { exporter } = loadExporter({ toast: (m) => toasts.push(m) });
    const res = exporter.start([], { container: null });
    t.assert(res === null, 'start([]) returns null (no throw)');
    t.assert(toasts.length >= 1, 'empty case surfaces a toast, not a crash');
    const res2 = exporter.start(null, { container: null });
    t.assert(res2 === null, 'start(null) returns null (no throw)');
  });

  await tester.group('GearExporter: overlay appends for real items', (t) => {
    const { exporter } = loadExporter({});
    const container = makeContainer();
    exporter.start(sampleItems(), { container: container });
    t.assert(container._children.length >= 1, 'overlay was appended to the container');
  });

  await tester.group('GearExporter i18n keys exist (EN + ES)', (t) => {
    const i18nSrc = fs.readFileSync(path.join(__dirname, 'i18n-dict.mjs'), 'utf8');
    ['title', 'summary', 'format', 'go', 'exported', 'items', 'categories', 'totalWeight']
      .forEach((k) => {
        t.assert(i18nSrc.indexOf("'panel.gear.export." + k + "':") !== -1,
          'EN has panel.gear.export.' + k);
      });
    t.assert(i18nSrc.indexOf("'panel.gear.export.title': 'Exportar Armario de Equipo'") !== -1,
      'ES has panel.gear.export.title');
  });

  await tester.group('GearClosetPanel opens window.GearExporter.start', (t) => {
    const panelSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');
    t.assert(/window\.GearExporter\.start\(items\)/.test(panelSrc),
      'panel opens the gear exporter dialog');
    t.assert(/_openGearExport\(_readItems\(\)\)/.test(panelSrc),
      'overflow export passes the live closet items');
    t.assert(/_openGearExport\(selectedItems\)/.test(panelSrc),
      'bulk export passes the selected items');
    t.assert(/if \(it\) _openGearExport\(\[it\]\)/.test(panelSrc),
      'detail export passes the single item');
  });

  await tester.group('gear-exporter.mjs is loaded by the shell', (t) => {
    const shellSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'index-shell.html'), 'utf8');
    t.assert(/<script type=\"module\" src=\"\/js\/gear-exporter\.mjs\"><\/script>/.test(shellSrc),
      'index-shell loads /js/gear-exporter.mjs');
  });

  return tester.report();
}

runTests().then((ok) => process.exit(ok ? 0 : 1));
