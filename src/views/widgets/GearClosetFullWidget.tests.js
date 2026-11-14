/**
 * GearClosetFullWidget.tests.js — the Active Trip inspector's Gear Closet
 * browse list (src/views/widgets/GearClosetFullWidget.mjs).
 *
 * Why this suite exists: the widget grouped by the RAW stored category and
 * ordered the groups with a bare `Object.keys(cats).sort()`, so the inspector
 * listed the same closet — 'Backpack > Clothing > Companion > Cook >
 * Essentials > Nutrition > Other > Shelter > Sleep > Water' — while the Gear
 * Closet panel and every pack surface listed it in the taxonomy's order. It
 * also split a legacy label form ('Cook', 'Nutrition') into a bucket of its
 * own instead of the 'Cook & Hydration' group the panel shows.
 *
 * These tests drive the real mount path with a mock slot and read the order
 * back out of the rendered markup, because the ORDER OF THE RENDERED ROWS is
 * the product — not an internal helper's return value.
 *
 * Run:    node src/views/widgets/GearClosetFullWidget.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TAXONOMY_DIR = path.join(__dirname, '..', '..', 'services');
const taxonomySrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearTaxonomy.mjs'), 'utf8');
const widgetSrc = fs.readFileSync(path.join(__dirname, 'GearClosetFullWidget.mjs'), 'utf8');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/** The rendered markup IS the output, so the slot captures it verbatim. */
function buildSlot() {
  const browse = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
  };
  return {
    _innerHTML: '',
    _storeUnsub: null,
    browse: browse,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector(sel) {
      return String(sel).indexOf('at-insp-gear-closet-browse') !== -1 ? browse : null;
    },
  };
}

function buildWidget(gearList) {
  const win = {
    appDataStore: {
      getGearList: () => gearList,
      subscribe: () => () => {},
    },
  };
  const sb = { console, window: win, document: undefined };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(stripEsm(taxonomySrc), sb, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripEsm(widgetSrc), sb, { filename: 'GearClosetFullWidget.mjs' });
  return sb;
}

/** Pull one class's text out of the rendered browse markup, in document order. */
function textsOf(html, cls) {
  const re = new RegExp('class="' + cls + '">([^<]*)<', 'g');
  const out = [];
  let m;
  while ((m = re.exec(html))) {
    // The renderer escapes text at the HTML boundary; the DOM would decode it,
    // so decode here to compare the TEXT the user sees.
    out.push(m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  }
  return out;
}

const CANONICAL = ['Backpack', 'Clothing', 'Companion', 'Sleep', 'Shelter',
  'Cook & Hydration', 'Essentials', 'Other', 'Water'];

// Canonical categories + two legacy label forms ('Cook', 'Nutrition', both
// canonise to 'Cook & Hydration') + one key the taxonomy does not rank
// ('Water'), which must sink to the end exactly as it does elsewhere.
const SEED = [
  { name: 'Quilt', category: 'Sleep', weight: 620 },
  { name: 'Tent', category: 'Shelter', weight: 1400 },
  { name: 'Stove', category: 'Cook', weight: 90 },
  { name: 'Rations', category: 'Nutrition', weight: 800 },
  { name: 'Bottle', category: 'Water', weight: 150 },
  { name: 'Pack', category: 'Backpack', weight: 1200 },
  { name: 'Hoody', category: 'Clothing', weight: 380 },
  { name: 'Headlamp', category: 'Essentials', weight: 80 },
  { name: 'Multitool', category: 'Other', weight: 170 },
  { name: 'Dog Lead', category: 'Companion', weight: 60 },
];

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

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

const tester = new SimpleTester();

(async () => {
  await tester.group('the inspector lists the closet in the shared taxonomy order, not alphabetically', (t) => {
    const sb = buildWidget(SEED);
    const slot = buildSlot();
    sb.mountGearClosetFull(slot, {});
    const html = slot.browse.innerHTML;
    const names = textsOf(html, 'gcc-name');
    const counts = textsOf(html, 'gcc-count');

    t.assert(same(names, CANONICAL),
      'groups read in the taxonomy order (expected ' + CANONICAL.join(' > ') + ', got ' + names.join(' > ') + ')');
    // The alphabetical sort put 'Cook' and 'Nutrition' between 'Companion' and
    // 'Other'; the panel has never shown either as a category of its own.
    t.assert(names.indexOf('Cook') === -1 && names.indexOf('Nutrition') === -1,
      'no legacy label form becomes a category bucket of its own');
    t.assert(names[0] === 'Backpack', 'the pack leads the list');
    t.assert(names[names.length - 1] === 'Water',
      'an unranked legacy key sinks last (got ' + JSON.stringify(names[names.length - 1]) + ')');
    const idx = names.indexOf('Cook & Hydration');
    t.assert(idx !== -1 && counts[idx] === '2 items',
      "both legacy rows land in ONE 'Cook & Hydration' bucket (got " + JSON.stringify(counts[idx]) + ')');
    t.assert(counts.length === names.length, 'every group header carries its count');
  });

  await tester.group('every row is rendered under its canonical group', (t) => {
    const sb = buildWidget(SEED);
    const slot = buildSlot();
    sb.mountGearClosetFull(slot, {});
    const html = slot.browse.innerHTML;
    SEED.forEach((row) => t.assert(html.indexOf(row.name) !== -1, 'row rendered: ' + row.name));
    // 10 rows, 9 canonical buckets: the two legacy labels share one group.
    t.assert(textsOf(html, 'gcc-name').length === 9,
      'the two legacy labels merge into one group (got ' + textsOf(html, 'gcc-name').length + ')');
  });

  await tester.group('output boundary: category and item names are escaped', (t) => {
    const sb = buildWidget([
      { name: '<img src=x onerror=alert(1)>', category: '<script>alert(2)</script>', weight: '<b>1</b>' },
      { name: 'Tent', category: 'Shelter', weight: 1400 },
    ]);
    const slot = buildSlot();
    sb.mountGearClosetFull(slot, {});
    const html = slot.browse.innerHTML;
    t.assert(html.indexOf('<img src=x') === -1, 'an item name cannot inject an <img> tag');
    t.assert(html.indexOf('&lt;img src=x onerror=alert(1)&gt;') !== -1,
      'the item name is rendered as text');
    t.assert(html.indexOf('<script>') === -1, 'a category cannot inject a <script> tag');
    t.assert(html.indexOf('&lt;script&gt;alert(2)&lt;/script&gt;') !== -1, 'the category is rendered as text');
    t.assert(html.indexOf('<b>1</b>') === -1 && html.indexOf('&lt;b&gt;1&lt;/b&gt;g') !== -1,
      'a non-numeric weight is escaped too');
  });

  await tester.group('an empty closet keeps the empty state', (t) => {
    const sb = buildWidget([]);
    const slot = buildSlot();
    sb.mountGearClosetFull(slot, {});
    t.assert(slot.browse.innerHTML.indexOf('at-insp-gear-closet-empty') !== -1,
      'an empty closet renders its empty state, not an empty list');
  });

  if (!tester.report()) process.exitCode = 1;
})();
