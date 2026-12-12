/**
 * NearbyTrailsFullWidget.tests.js — the right-panel Nearby POIs view.
 * ==================================================================
 *
 * Tests:
 *   1. Registration (WidgetRegistry + meta, so the card's ⛶ can resolve)
 *   2. The panel always renders the fuelling summary
 *   3. Every place is listed, in the order the card's data seam returned them
 *   4. The filter pills offer only the types present and filter the list
 *   5. The map door opens the READ-ONLY map framed on the base + filtered places
 *
 * The panel is a second HOST for the card's data, so these tests stub the
 * bridges (`window.nearbyTrailsPanelData`,
 * `nearbyTrailsPoiListHtml`) and assert the panel asks them — a second
 * "what is nearby" model is the bug this file exists to prevent.
 *
 * Run: node src/views/widgets/NearbyTrailsFullWidget.tests.js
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

const src = fs.readFileSync(path.join(__dirname, 'NearbyTrailsFullWidget.mjs'), 'utf8');

const BASE = { lat: 40.0, lon: -3.0, name: 'Home' };
const POIS = [
  { id: 'p1', name: 'Cedar Spring', catId: 'water', catIcon: '💧', catLabel: 'Water', lat: 40.01, lon: -3.01, baseKm: 1.4, saved: true },
  { id: 'p2', name: 'Ridge Hut', catId: 'shelter', catIcon: '🛖', catLabel: 'Shelter', lat: 40.02, lon: -3.02, baseKm: 2.9, saved: false },
  { id: 'p3', name: 'Village store', catId: 'food', catIcon: '🍽️', catLabel: 'Food', lat: 40.03, lon: -3.03, baseKm: 4.1, saved: false },
];

function runSandbox(custom = {}) {
  const registered = {};
  const metas = {};
  const listCalls = [];
  const panelCalls = [];
  const data = custom.data || { base: BASE, pois: POIS.slice() };
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    isFinite,
    Number,
    String,
    Array,
    Math,
    JSON,
    globalT: (k) => custom.t && custom.t[k] ? custom.t[k] : k,
    nearbyTrailsPanelData: () => data,
    nearbyTrailsPoiListHtml: (props, type) => {
      listCalls.push(type || '');
      const rows = data.pois.filter((p) => !type || p.catId === type);
      return '<div class="wr-poi-list">' + rows.map((p) =>
        '<div class="wr-source-card wr-source-card--poi" data-wr-poi-id="' + p.id + '" role="button" tabindex="0"'
        + ' data-wr-poi-lat="' + p.lat + '" data-wr-poi-lon="' + p.lon + '" data-wr-poi-name="' + p.name + '">'
        + p.name + '</div>').join('') + '</div>';
    },
    globalShowPanel: (id, props) => { panelCalls.push({ id, props }); return true; },
    WidgetRegistry: {
      register: (name, desc) => { registered[name] = desc; },
      registerMeta: (name, meta) => { metas[name] = meta; }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripEsm(src), ctx);
  return { sandbox, registered, metas, listCalls, panelCalls };
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Registration makes the card\'s expand button resolve', (t) => {
    const { registered, metas } = runSandbox();
    t.assert(registered.NearbyTrailsFull && typeof registered.NearbyTrailsFull.mount === 'function',
      'registered as the NearbyTrailsFull widget variant');
    t.assert(metas.NearbyTrailsFull && metas.NearbyTrailsFull.pluginId === 'map',
      'meta exists and carries the card\'s plugin owner (map)');
  });

  // THE FUELLING SUMMARY MOVED TO THE HYDRATION CARD (user instruction
  // 2026-12-12: "move here: class=widget hydration-tracker-widget"). This panel
  // states PLACES; its four fuel tiles are `TripFuelSummary.mjs`'s now, drawn by
  // the hydration tracker, so the old seam must not creep back here.
  await tester.group('2. The fuelling summary is NOT drawn here any more', (t) => {
    const { sandbox } = runSandbox();
    const html = sandbox.nearbyTrailsFullHtml({}, '');
    t.assert(html.indexOf('data-panel-name="NearbyTrails"') !== -1, 'names the panel it belongs to');
    t.assert(html.indexOf('wr-fuel') === -1 && html.indexOf('ntf-fuel') === -1,
      'no fuelling tiles and no fuel wrapper (the hydration card hosts them)');
    t.assert(html.indexOf('class="ntf"') !== -1, 'the panel shell renders');
    t.assert(/ntf-pois/.test(html) || /ntf-empty/.test(html), 'and its own places still stand');
  });

  await tester.group('3. Every place is listed, nearest first', (t) => {
    const { sandbox, listCalls } = runSandbox();
    const html = sandbox.nearbyTrailsFullHtml({}, '');
    const order = ['Cedar Spring', 'Ridge Hut', 'Village store'].map((n) => html.indexOf(n));
    t.assert(order.every((i) => i !== -1), 'all three places are listed (the card shows only the nearest)');
    t.assert(order[0] < order[1] && order[1] < order[2], 'and in the distance order the seam returned');
    t.assert(listCalls[0] === '', 'the list is asked through the shared seam with no filter');
    t.assert(/ntf-count[^>]*>3</.test(html), 'the count states the total (got ' + (html.match(/ntf-count[^>]*>(\d+)/) || [])[1] + ')');
    t.assert(html.indexOf('data-ntf-map="1"') !== -1, 'and the map door is offered');
  });

  await tester.group('4. Filter pills — only the types present, and they filter', (t) => {
    const { sandbox, listCalls } = runSandbox();
    const all = sandbox.nearbyTrailsFullHtml({}, '');
    t.assert(/data-ntf-filter=""[^>]*aria-pressed="true"/.test(all), '"All" is selected by default');
    t.assert(all.indexOf('data-ntf-filter="water"') !== -1
      && all.indexOf('data-ntf-filter="shelter"') !== -1
      && all.indexOf('data-ntf-filter="food"') !== -1, 'one pill per present type');
    t.assert(all.indexOf('data-ntf-filter="camp"') === -1, 'and none for a type no place has');
    // Per-pill counts (user request): every pill states how many places it
    // holds before it is pressed, counted from the full list.
    const pillCounts = (all.match(/ntf-pill-count">(\d+)</g) || []);
    t.assert(pillCounts.length === 4, 'every pill carries a count badge (got ' + pillCounts.length + ')');
    t.assert(pillCounts[0] === 'ntf-pill-count">3<', 'the All pill states the total');
    t.assert(pillCounts.slice(1).every((s) => s === 'ntf-pill-count">1<'),
      'each type pill states its own count (got ' + pillCounts.join(',') + ')');
    const only = sandbox.nearbyTrailsFullHtml({}, 'water');
    t.assert(listCalls[listCalls.length - 1] === 'water', 'the chosen type reaches the shared list seam');
    t.assert(only.indexOf('Cedar Spring') !== -1 && only.indexOf('Ridge Hut') === -1,
      'and the list really is filtered');
    t.assert(/data-ntf-filter="water"[^>]*aria-pressed="true"/.test(only), 'the water pill shows its pressed state');
    t.assert(/ntf-count[^>]*>1</.test(only), 'the count follows the filter');
  });

  await tester.group('5. The map door is READ-ONLY and frames base + places', (t) => {
    // Preferred path: the rail Map tab's own seam, when a deployed route
    // exists (user request: "show the same as when we tap" the Map rail tab).
    const rail = runSandbox();
    let railCalls = 0;
    rail.sandbox.globalGetActiveTripRoute = () => ({ routeId: 'r1', waypoints: [{ lat: 1, lon: 2 }] });
    rail.sandbox.globalOpenActiveTripMap = () => { railCalls += 1; };
    t.assert(rail.sandbox.nearbyTrailsFullOpenMap({}, '') === true, 'the rail seam reports success');
    t.assert(railCalls === 1, 'the trip route opens through the SAME seam as the Map rail tab');
    t.assert(rail.panelCalls.length === 0, 'and no second, POI-framed map is mounted beside it');

    const { sandbox, panelCalls } = runSandbox();
    t.assert(sandbox.nearbyTrailsFullOpenMap({}, '') === true, 'opening the map reports success');
    const call = panelCalls[0] || {};
    const props = call.props || {};
    t.assert(call.id === 'map', 'it opens the app\'s map panel');
    t.assert(props.readOnly === true, 'in read-only mode');
    t.assert((props.waypoints || []).length === 1, 'the base is the only stop seeded (got ' + (props.waypoints || []).length + ')');
    t.assert((props.focusPois || []).length === 3, 'every place is framed (got ' + (props.focusPois || []).length + ')');
    // Filtered: the frame follows the list the reader is looking at.
    const sb2 = runSandbox();
    sb2.sandbox.nearbyTrailsFullOpenMap({}, 'food');
    const focus = (sb2.panelCalls[0] && sb2.panelCalls[0].props && sb2.panelCalls[0].props.focusPois) || [];
    t.assert(focus.length === 1 && focus[0].pointType === 'food', 'a filtered frame carries only that type');
  });

  await tester.group('6. No places — honest empty state, no dead map door', (t) => {
    const { sandbox } = runSandbox({ data: { base: BASE, pois: [] } });
    const html = sandbox.nearbyTrailsFullHtml({}, '');
    t.assert(html.indexOf('ntf-empty') !== -1, 'states that nothing is tagged yet');
    t.assert(html.indexOf('data-ntf-map') === -1, 'and offers no map button for an empty set');
    t.assert(html.indexOf('wr-fuel') === -1,
      'and no fuel tiles either — they belong to the hydration card now');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
