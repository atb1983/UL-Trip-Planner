/**
 * TripHistoryFullWidget.tests.js — Trip History full-pane tests.
 *
 * Coverage (v2 mockup parity):
 *   1. Static source check — mount attached, no alerts, safe links.
 *   2. Hero stats — badge + total km / elev / hrs chips.
 *   3. Year filter chips — All Time + per-year counts; clicking filters.
 *   4. Search — filters cards by name/location; no-match empty state.
 *   5. Grid/Table view toggle — table renders rows; cards render grid.
 *   6. Card/row click opens the journal trip-details subpanel.
 *
 * Run: node src/views/widgets/TripHistoryFullWidget.tests.js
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
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripHistoryFullWidget.mjs'), 'utf8');

function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _nodes: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    _mkNode(sel) {
      const node = {
        _listeners: {},
        _classes: new Set(),
        _attrs: {},
        value: '',
        textContent: '',
        _innerHTML: '',
        get innerHTML() { return this._innerHTML; },
        set innerHTML(v) { this._innerHTML = String(v); },
        addEventListener(type, fn) { node._listeners[type] = fn; },
        classList: {
          add: (c) => node._classes.add(c),
          remove: (c) => node._classes.delete(c),
          contains: (c) => node._classes.has(c),
        },
        setAttribute: (n, v) => { node._attrs[n] = String(v); },
        getAttribute: (n) => (n in node._attrs ? node._attrs[n] : null),
        removeAttribute: (n) => { delete node._attrs[n]; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        closest() { return null; },
      };
      return node;
    },
    querySelector(sel) {
      if (!this._nodes[sel]) this._nodes[sel] = this._mkNode(sel);
      return this._nodes[sel];
    },
    querySelectorAll(sel) {
      // Toggle buttons: expose grid + table variants (indexed per selector).
      const out = [];
      for (let i = 0; i < 2; i++) {
        const key = sel + ':' + i;
        if (!this._nodes[key]) {
          const n = this._mkNode(key);
          n._attrs['data-th-view'] = i === 0 ? 'grid' : 'table';
          this._nodes[key] = n;
        }
        out.push(this._nodes[key]);
      }
      return out;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const store = opts.localStorage || {};
  const win = {
    console: console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    WidgetRegistry: { register() {} },
  };
  if (opts.inspector) win.globalRightInspector = opts.inspector;
  if (opts.globals) Object.assign(win, opts.globals);
  const sb = { console, document: { createElement: () => ({}) }, window: win };
  const ctx = vm.createContext(sb);
  // The ONE distance resolver (js/trip-distance.mjs), run in BEFORE the widget: it is
  // reached through its frozen bridge rather than an import (PR-SEP-91). Three sites in
  // this file resolved the alias family themselves, byte-identically, in an order no
  // other file used. PR-SEP-15 / D26.
  vm.runInContext(stripEsm(require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', '..', 'js', 'trip-distance.mjs'), 'utf8')),
    ctx, { filename: 'trip-distance.mjs' });
  return ctx;
}

function sampleTrips() {
  return [
    { name: 'Yosemite Loop', locationName: 'Yosemite', km: 12, elevationGain: 900, durationHrs: 6, completedAt: new Date('2026-06-15').getTime() },
    { name: 'Zion Traverse', locationName: 'Zion', km: 20, elevationGain: 1400, durationHrs: 9, completedAt: new Date('2025-09-02').getTime() },
    { name: 'Grand Canyon R2R', locationName: 'Grand Canyon', km: 34, elevationGain: 2100, durationHrs: 14, completedAt: new Date('2025-04-20').getTime() },
  ];
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('static source check: mount attached, no alert(), no unsafe onclick', (t) => {
    t.assert(/window\.mountTripHistoryFull\s*=/.test(mjsSrc), 'mount attached to window');
    t.assert(/WidgetRegistry\.register\('TripHistoryFull'/.test(mjsSrc), 'registered in WidgetRegistry');
    t.assert(!/alert\(/.test(mjsSrc), 'no alert() calls (mockup used alert; real impl must not)');
    t.assert(!/onclick=/.test(mjsSrc), 'no inline onclick handlers');
  });

  await tester.group('hero stats: badge + total km / elev / hrs chips', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountTripHistoryFull(slot, { logs: sampleTrips() });
    const binds = {
      'at-insp-trip-history-badge': slot.querySelector('[data-bind="at-insp-trip-history-badge"]'),
      'th-total-trips': slot.querySelector('[data-bind="th-total-trips"]'),
      'th-total-km': slot.querySelector('[data-bind="th-total-km"]'),
      'th-total-elev': slot.querySelector('[data-bind="th-total-elev"]'),
      'th-total-hrs': slot.querySelector('[data-bind="th-total-hrs"]'),
    };
    t.assert(binds['at-insp-trip-history-badge'].textContent === '3 trips', 'badge shows trip count');
    t.assert(binds['th-total-trips'].textContent === '3', 'trips chip = 3');
    t.assert(binds['th-total-km'].textContent === '66', 'km chip totals 66 (12+20+34)');
    t.assert(binds['th-total-elev'].textContent === '4400', 'elev chip totals 4400 m');
    t.assert(binds['th-total-hrs'].textContent === '29', 'hours chip totals 29 h');
  });

  await tester.group('year filter chips: All Time + per-year counts, click filters the list', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountTripHistoryFull(slot, { logs: sampleTrips() });
    const filtersEl = slot.querySelector('#th-filters');
    t.assert(filtersEl._innerHTML.includes('All Time (3)'), 'All Time chip shows total count');
    t.assert(filtersEl._innerHTML.includes('2026 (1)'), '2026 chip shows its count');
    t.assert(filtersEl._innerHTML.includes('2025 (2)'), '2025 chip shows its count');

    // Click the 2025 chip → only the two 2025 trips render as cards.
    filtersEl._listeners['click']({
      target: { closest: (s) => (s === '.th-filter-btn' ? { getAttribute: () => '2025' } : null) },
    });
    const listEl = slot.querySelector('#at-insp-trip-history-list');
    t.assert(listEl._innerHTML.includes('Zion Traverse') && listEl._innerHTML.includes('Grand Canyon R2R'),
      '2025 filter keeps only 2025 trips');
    t.assert(!listEl._innerHTML.includes('Yosemite Loop'),
      '2025 filter drops the 2026 trip');
    t.assert(filtersEl._innerHTML.includes('2025 (2)') && /th-filter-btn active/.test(filtersEl._innerHTML),
      'chip row re-renders with the active year marked');
  });

  await tester.group('search: filters cards by name, no-match shows empty state', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountTripHistoryFull(slot, { logs: sampleTrips() });
    const searchEl = slot.querySelector('#th-search-input');
    const listEl = slot.querySelector('#at-insp-trip-history-list');

    searchEl.value = 'zion';
    searchEl._listeners['input']({ target: { value: 'zion' } });
    t.assert(listEl._innerHTML.includes('Zion Traverse') && !listEl._innerHTML.includes('Yosemite Loop'),
      'search narrows the grid to matching trips');

    searchEl.value = 'nowhere';
    searchEl._listeners['input']({ target: { value: 'nowhere' } });
    t.assert(listEl._innerHTML.includes('No trips match'), 'no-match search shows the empty state');
  });

  await tester.group('view toggle: table renders rows, grid renders cards', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountTripHistoryFull(slot, { logs: sampleTrips() });
    const listEl = slot.querySelector('#at-insp-trip-history-list');
    t.assert(listEl._innerHTML.includes('th-3d-card'), 'default view is the card grid');

    const toggles = slot.querySelectorAll('[data-th-view]');
    const tableBtn = toggles.find((n) => n.getAttribute('data-th-view') === 'table');
    tableBtn._listeners['click']();
    t.assert(listEl._innerHTML.includes('th-table'), 'toggle switches to the table view');
    t.assert(listEl._innerHTML.includes('Grand Canyon R2R') && listEl._innerHTML.includes('th-inspect-btn'),
      'table renders every trip row with an Inspect action');
    t.assert(tableBtn._classes.has('active') && tableBtn._attrs['aria-pressed'] === 'true',
      'active toggle is marked pressed');
  });

  await tester.group('card click opens the journal trip-details subpanel', (t) => {
    let opened = null;
    const sb = buildSandbox({
      inspector: {
        openSubPanel: function (id, opts) { opened = { id, opts }; return true; },
        mountPanel: function () {},
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountTripHistoryFull(slot, { logs: sampleTrips() });
    const listEl = slot.querySelector('#at-insp-trip-history-list');
    // First card = newest trip (Yosemite Loop, 2026).
    listEl._listeners['click']({
      target: { closest: (s) => (s === '[data-th-idx]' ? { getAttribute: () => '0' } : null) },
    });
    t.assert(opened && opened.id === 'journal', 'card click opens the journal panel');
    t.assert(opened && opened.opts.props && opened.opts.props.trip && opened.opts.props.trip.name === 'Yosemite Loop',
      'details subpanel receives the clicked trip object');
  });

  return tester.report();
}

runTests()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((err) => { console.error('Test runner crashed:', err); process.exit(2); });
