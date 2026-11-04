/**
 * SummaryFullWidget.tests.js — Trip Summary panel widget tests.
 *
 * Coverage:
 *   1. Static source check — mount functions + real-timeline helpers.
 *   2. Trip Stats card renders the REAL timeline rows (Started / Finished /
 *      Elapsed between the actual deploy and completion stamps — user
 *      request: the sf-card must show the true elapsed time between
 *      starting and finishing the trip).
 *   3. No timestamps → no timeline rows.
 *   4. Active trip (deploy stamp, no completion) → Started + elapsed so
 *      far, no Finished row.
 *
 * Run:    node src/views/widgets/SummaryFullWidget.tests.js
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

const mjsSrc = fs.readFileSync(path.join(__dirname, 'SummaryFullWidget.mjs'), 'utf8');
// GearPackCore owns the checklist AND the used-state map beside it. The widget
// imports its used-state seam as real ESM; stripEsm drops that import, so the
// sandbox gets the REAL core first (the GearCategoryFullWidget /
// HydrationTrackerWidget harness pattern) instead of a hand-written stand-in.
const gearPackCoreSrc = fs.readFileSync(path.join(__dirname, 'GearPackCore.mjs'), 'utf8');
// The Water & Food card reads the SHARED hydration engine, so the harness runs
// the REAL service (and the effort grade it imports) into the sandbox — the same
// arrangement the widget uses at runtime, rather than a hand-written stand-in
// whose numbers could agree with the widget while both disagree with the app.
const effortGradeSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'EffortGrade.mjs'), 'utf8');
const hydrationSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'HydrationScenario.mjs'), 'utf8');
// The at-rest baselines as the fixture ships them, including the optional
// refinement blocks.
const NUTRITION_CONFIG = {
  duration: {
    quickWindowMaxHrs: 6, quickWindowActiveOffsetHrs: 1, dayWindowMaxHrs: 18,
    dayWindowActiveMaxHrs: 10, overnightActiveHrsPerDay: 10, overnightRestHrsPerDay: 14,
    tripEdgeDayActiveHrs: 8,
  },
  intensity: { rates: {
    low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
    standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
    aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 },
  } },
  environment: { tiers: [
    { tempC: 35, envMult: 1.5, exclusive: false },
    { tempC: 28, envMult: 1.3, exclusive: false },
    { tempC: 25, envMult: 1.1, exclusive: true },
  ] },
  electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
  human: {
    restWater: 0.6, restCal: 1,
    restModel: {
      mifflin: { weightCoef: 10, heightCoef: 6.25, ageCoef: 5, sexOffset: { male: 5, female: -161 }, hoursPerDay: 24 },
      adultMinAge: 18, minRestCalPerKgHr: 0.5, maxRestCalPerKgHr: 1.6,
    },
  },
  dog: { restWater: 0.9, restCal: 1.6, stageFactors: { puppy: 1.5, adult: 1.0, senior: 0.85 } },
  consumables: { kcalPerKg: 4000 },
};

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  // A real (in-memory) localStorage. It used to answer null for every key,
  // which made the checklist/used-state paths untestable here; an empty map
  // preserves that behaviour for every existing case.
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    atReadTripDraft: opts.draft !== undefined ? function () { return opts.draft; } : function () { return null; },
    atDeriveTripState: opts.state ? function () { return opts.state; } : function () { return 'pre-deploy'; },
    atComputeWeatherScore: opts.score !== undefined ? function () { return opts.score; } : function () { return 85; },
    atLoadConfirmState: opts.confirmState ? function () { return opts.confirmState; } : function () { return {}; },
    atReadLatestArchivedTrip: opts.archivedTrip !== undefined
      ? function () { return opts.archivedTrip; }
      : undefined,
    // The engine reads its rates off this global (the fixture ships as a
    // script); without it the Water & Food card correctly renders nothing.
    NUTRITION_CONFIG: Object.prototype.hasOwnProperty.call(opts, 'nutritionConfig') ? opts.nutritionConfig : NUTRITION_CONFIG,
    globalShowToast: function () {},
    globalShowPanel: function () {},
    console: console,
  };
  // Real window events + a real CustomEvent, so the panel's used-state
  // live-sync is exercised for real rather than stubbed out. The listener
  // table is exposed as `fire` so a test can dispatch exactly what
  // GearPackCore announces.
  const listeners = {};
  win.addEventListener = function (type, fn) {
    (listeners[type] || (listeners[type] = [])).push(fn);
  };
  win.removeEventListener = function (type, fn) {
    const arr = listeners[type] || [];
    const i = arr.indexOf(fn);
    if (i !== -1) arr.splice(i, 1);
  };
  win.CustomEvent = function CustomEvent(type) { this.type = type; };
  win.__dispatched = [];
  win.dispatchEvent = function (evt) {
    win.__dispatched.push(evt && evt.type);
    const arr = (listeners && listeners[evt && evt.type]) || [];
    for (let i = 0; i < arr.length; i++) arr[i](evt);
    return true;
  };
  // A document element stub with the real contract the live-sync re-render
  // uses: assigning innerHTML yields a single parsed first child, which is
  // exactly the shape the card builder returns (one top-level div).
  const makeEl = function (tag) {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      childNodes: [],
      parentNode: null,
      setAttribute() {},
      appendChild(c) { el.childNodes.push(c); c.parentNode = el; },
      removeChild(c) { const i = el.childNodes.indexOf(c); if (i !== -1) el.childNodes.splice(i, 1); c.parentNode = null; },
      replaceChild(next, old) {
        const i = el.childNodes.indexOf(old);
        if (i !== -1) { el.childNodes[i] = next; next.parentNode = el; }
        old.parentNode = null;
      },
      get firstChild() { return el.childNodes[0] || null; },
      get firstElementChild() { return el.childNodes[0] || null; },
      set innerHTML(v) {
        el._html = String(v);
        el.childNodes = String(v) ? [{ _html: String(v), tagName: 'DIV', parentNode: el }] : [];
      },
      get innerHTML() { return el._html || ''; },
    };
    return el;
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement: makeEl, head: { appendChild() {} } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // The ONE distance resolver (js/trip-distance.mjs), run in BEFORE the widget: it is
  // reached through its frozen bridge rather than an import (PR-SEP-91), so without it
  // this widget answers its caller's fallback and the assertion below reports "no
  // distance" against an archived trip that HAS one. PR-SEP-15 / D26.
  vm.runInContext(stripEsm(require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', '..', 'js', 'trip-distance.mjs'), 'utf8')),
    sb, { filename: 'trip-distance.mjs' });
  vm.runInContext(stripEsm(gearPackCoreSrc), sb, { filename: 'GearPackCore.mjs' });
  vm.runInContext(stripEsm(effortGradeSrc), sb, { filename: 'EffortGrade.mjs' });
  vm.runInContext(stripEsm(hydrationSrc), sb, { filename: 'HydrationScenario.mjs' });
  // The core's used-state seam as it stands BEFORE the widget source runs. A
  // private copy in the panel would REBIND this name while evaluating, so
  // identity after the load is a behavioural (not regex) proof that the panel
  // consumes the seam instead of shadowing it.
  const coreUsedState = sb._getUsedState;
  vm.runInContext(stripEsm(mjsSrc), sb);
  return {
    sandbox: sb,
    window: win,
    storage: storage,
    coreUsedState: coreUsedState,
    // Dispatch a window event the way the app does.
    fire: function (type) { win.dispatchEvent(new win.CustomEvent(type)); },
    // How many listeners are currently bound for a type (leak check).
    listenerCount: function (type) { return (listeners[type] || []).length; },
    dispatched: function (type) { return win.__dispatched.filter(function (x) { return x === type; }).length; },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SummaryFullWidget.mjs: static source check', (t) => {
    // Used-state has ONE owner. The Gear Performance card used to keep a
    // private reader for `td_gear_used_state` — the same key the Gear Pack
    // card, its dead-weight modal and the Active Trip panel write — which is
    // how the summary ends up disagreeing with the pack about what you
    // carried. It now imports the canonical seam (the widget is a real ESM
    // module: index-shell.html loads it in the same import block as
    // GearCategoryFullWidget; the stale "legacy include pipeline" note never
    // described a real include directive).
    t.assert(/import \{[^}]*_getUsedState[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      "imports the canonical used-state reader from '/js/widgets/GearPackCore.mjs'");
    t.assert(!/function _getUsedState\b/.test(mjsSrc),
      'the private used-state reader copy is gone');
    t.assert(mjsSrc.indexOf("'td_gear_used_state'") === -1,
      'the panel no longer names the used-state storage key itself (GearPackCore owns it)');
    t.assert(/window\.mountSummaryFull\s*=/.test(mjsSrc)
      && /window\.unmountSummaryFull\s*=/.test(mjsSrc),
      'mount + unmount attached to window');
    t.assert(/WidgetRegistry\.register\('SummaryFull'/.test(mjsSrc),
      'registered as SummaryFull in WidgetRegistry');
    // Real-timeline helpers (user request): the stats card reads the
    // confirm-state deploy/completion stamps.
    t.assert(/mission_deployed_at/.test(mjsSrc) && /mission_completed_at/.test(mjsSrc),
      'Trip Stats reads the real deploy + completion stamps');
    t.assert(/function _fmtElapsed/.test(mjsSrc) && /function _fmtStamp/.test(mjsSrc),
      'elapsed + stamp formatters exist');
    // Finished-trip fallback (user request): the live draft is cleared at
    // finish, so the widget re-sources completed trips from the newest
    // archived entry — never the "Load trip data" demo state.
    t.assert(/atReadLatestArchivedTrip/.test(mjsSrc) && /_archivedTripToDraft/.test(mjsSrc),
      'completed trips fall back to the newest archived history entry');
    t.assert(/function _validScore/.test(mjsSrc),
      'a real persisted score (0-100) is the only score shown for a completed trip');
    t.assert(mjsSrc.indexOf('sf-recap') === -1,
      'the recap strip is gone — the hero name + Completed badge already state it');
    t.assert(/\.sf-gear-cat-wrap/.test(mjsSrc),
      'gear categories are disclosures (the band, with the rows behind one tap)');
    t.assert(/\.sf-note \{/.test(mjsSrc),
      'the gear footnote is a class (.sf-note), not an inline style');
    // The pace read was aimed at a key NOTHING writes (`td_waypoint_checkins`;
    // the store is `td_wp_checkins`, owned by WaypointCheckins) and assumed a
    // bare array over route-scoped records — so pace was always '--'. It now
    // goes through the owner's own read.
    t.assert(mjsSrc.indexOf("'td_waypoint_checkins'") === -1,
      'the summary no longer names a check-in key of its own');
    t.assert(/window\.WaypointCheckins/.test(mjsSrc) && /loadCheckins\(/.test(mjsSrc),
      'pace reads the trip check-ins through the WaypointCheckins owner');
  });

  const DRAFT = { origin: 'Sierra', activity: 'hike', durationDays: 3, distance: 42 };

  await tester.group('Trip Stats card shows the REAL started / finished / elapsed timeline', (t) => {
    // Deploy 2d 5h before completion → elapsed "2d 5h 0m".
    const complete = Date.now();
    const deployed = complete - (2 * 86400000 + 5 * 3600000);
    const ctx = buildSandbox({
      draft: DRAFT,
      state: 'complete',
      score: 88,
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Trip Stats') !== -1, 'stats card renders');
    t.assert(html.indexOf('🕐 Started') !== -1, 'Started row present');
    t.assert(html.indexOf('🏁 Finished') !== -1, 'Finished row present');
    t.assert(html.indexOf('⏳ Elapsed') !== -1, 'Elapsed row present');
    t.assert(html.indexOf('2d 5h 0m') !== -1,
      'elapsed is the REAL start→finish gap (got ' + html.slice(html.indexOf('⏳ Elapsed'), html.indexOf('⏳ Elapsed') + 60) + ')');
  });

  await tester.group('Trip Stats pace reads THIS trip\u2019s own check-ins', (t) => {
    // 42 km covered between two check-ins 2h apart \u2192 21.0 km/h, read from the
    // route-scoped list under the key the writers actually use.
    const ctx = buildSandbox({
      draft: DRAFT,
      state: 'complete',
      storage: {
        td_wp_checkins: JSON.stringify([
          { wpId: 'wp-1', routeKey: 'r-42', timestamp: 1000 },
          { wpId: 'wp-2', routeKey: 'r-42', timestamp: 1000 + 2 * 3600000 },
          // ANOTHER route: it must not contribute to this trip's pace.
          { wpId: 'wp-9', routeKey: 'r-99', timestamp: 1 },
        ]),
      },
    });
    // On `window` itself: the widget reaches both seams as `window.<X>`, so a
    // sandbox-global stub would be invisible to the very read under test.
    ctx.window.WaypointCheckins = {
      loadCheckins: function (store, routeKey) {
        var raw = store ? store.getItem('td_wp_checkins') : null;
        var list = raw ? JSON.parse(raw) : [];
        return list.filter(function (e) { return e.routeKey === routeKey; });
      },
    };
    ctx.window.RouteUiHelpers = { activeRouteKey: function () { return 'r-42'; } };
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('21.0 km/h') !== -1,
      'the pace row states the real pace from the check-ins (got: '
        + (html.match(/[\d.]+ km\/h|--/) || ['none'])[0] + ')');

    // No check-ins at all → an honest '--', never a made-up pace.
    const empty = buildSandbox({ draft: DRAFT, state: 'complete' });
    const slot2 = buildMockSlot();
    empty.window.mountSummaryFull(slot2, { draft: DRAFT });
    t.assert(slot2._innerHTML.indexOf('21.0 km/h') === -1,
      'a trip with no check-ins states no pace');
  });

  await tester.group('Gear Performance card describes the PACK, not the closet', (t) => {
    // User: the card rendered "0 items · No gear items loaded" on a trip whose
    // pack was full. `totalList` is a field of the mission PAYLOAD, so a trip
    // whose record does not carry one fell through to the gear closet — and with
    // a sparse closet, to nothing at all.
    //
    // The subject is the PACK, read through GearPackCore's seams. This suite
    // loads the REAL GearPackCore into the sandbox, so these are real packed /
    // used maps through the real normalizers, not a stub of them.
    const packed = { 'Kestrel 28': true, Ridgeline: true };
    const closet = [
      { name: 'Kestrel 28', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', weight: 1100, bestForTemp: 'any' },
      { name: 'Ridgeline', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', weight: 900, bestForTemp: 'any' },
      { name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', weight: 450, bestForTemp: 'lt0' },
    ];
    const render = (extra) => {
      const ctx = buildSandbox(Object.assign({
        draft: DRAFT,
        state: 'complete',
        storage: {
          td_gear_closet: JSON.stringify(closet),
          td_gear_checklist: JSON.stringify(packed),
          td_gear_used_state: JSON.stringify({ Ridgeline: false }),
        },
        globals: { appDataStore: { getGearList: function () { return closet; } } },
      }, extra || {}));
      const slot = buildMockSlot();
      ctx.window.mountSummaryFull(slot, { draft: DRAFT });
      return slot._innerHTML;
    };

    const html = render();
    t.assert(html.indexOf('Gear Performance') !== -1, 'the card renders');
    t.assert(html.indexOf('No gear items loaded') === -1,
      'a packed trip no longer claims no gear was loaded');
    // The PACK is the subject: two packed rows, not the three-item closet.
    t.assert(/>2 items</.test(html) || html.indexOf('2 items') !== -1,
      "the head count is the PACK's two rows, not the closet's three (got: "
        + (html.match(/\d+ items/) || ['none'])[0] + ')');
    t.assert(html.indexOf('Kestrel 28') !== -1 && html.indexOf('Ridgeline') !== -1,
      'the packed items are named');
    t.assert(html.indexOf('Down Parka') === -1,
      'an unpacked closet item is NOT described as carried — that is the closet-as-pack bug this closes');

    // ── A FINISHED TRIP READS ITS OWN RECORD, NOT LIVE PACK STATE ──────────
    // The card built from the LIVE checklist, which the finish teardown empties,
    // and then fell back to the closet — so a finished trip could describe the
    // next trip's pack, and its dead weight could read "None" over a trip that
    // had plenty. `review.gear` is the trip's own pack.
    const recordCtx = buildSandbox({
      draft: DRAFT,
      state: 'complete',
      archivedTrip: {
        review: {
          gear: [
            { name: 'Daypack 20-25 L', cat: 'Backpack', g: 450, unused: false, worn: false },
            { name: 'Sun Hoody', cat: 'Clothing', g: 180, unused: false, worn: true },
            { name: 'Puffy Jacket', cat: 'Clothing', g: 630, unused: true, worn: false },
          ],
          hnp: { meals: [], days: [] },
        },
      },
      // The live pack state still says something else entirely (the NEXT trip).
      storage: {
        td_gear_closet: JSON.stringify(closet),
        td_gear_checklist: JSON.stringify(packed),
        td_gear_used_state: JSON.stringify({ Ridgeline: false }),
      },
    });
    const slotR = buildMockSlot();
    recordCtx.window.mountSummaryFull(slotR, { draft: DRAFT });
    const recHtml = slotR._innerHTML;
    t.assert(recHtml.indexOf('Daypack 20-25 L') !== -1 && recHtml.indexOf('Puffy Jacket') !== -1,
      'a finished trip\u2019s card lists the pack its record carries');
    t.assert(recHtml.indexOf('Ridgeline') === -1,
      '\u2026and never the live checklist\u2019s rows, which belong to the next trip');
    t.assert(recHtml.indexOf('630 g') !== -1,
      '\u2026with the dead weight the record states, not "None"');
    t.assert(recHtml.indexOf('1.1 kg') !== -1 && recHtml.indexOf('180 g') !== -1,
      '\u2026and the worn layer counted on the body, not into the bag (450 + 630)');
    // Carried / worn / total are now three DIFFERENT numbers with the labels to
    // match: the headline used to say "Total pack weight" over the carried sum.
    t.assert(/🎒 Carried/.test(recHtml) && /👕 Worn on body/.test(recHtml)
      && /⚖️ Total pack weight<\/span><span class="v">1.26 kg/.test(recHtml),
      'the totals split into carried, worn and their sum (450 + 630 / 180 / 1.26 kg)');
    // A category band states its TOTAL load: worn layers used to be excluded
    // from it, so a fully-worn category printed "0 g" beside weighed rows.
    t.assert(/Clothing<\/span><span class="sf-gear-cat-meta">2 · 810 g/.test(recHtml),
      'the Clothing band states 810 g (180 worn + 630 carried), not 0 g');
    // One tag per EXCEPTION. 19 rows each wearing "✓ Used" reprinted the card's
    // own totals; the used rows now carry no tag at all.
    t.assert(recHtml.indexOf('✓ Used') === -1,
      'no per-row "✓ Used" wall — only unused / not-packed rows are tagged');
    t.assert(/✗ Unused/.test(recHtml),
      'the one unused row still says so');
    t.assert(/Recorded when you finished this trip/.test(recHtml),
      '\u2026saying the rows are the finish record');
    t.assert(recHtml.indexOf('sf-tag-unused-closet') === -1,
      '\u2026and offering no live closet edit over a logged trip');

    // A trip with no pack at all still gets the honest empty card rather than a
    // fabricated list.
    const emptyHtml = render({ storage: { td_gear_closet: JSON.stringify([]) } });
    t.assert(emptyHtml.indexOf('No gear items loaded') !== -1 || emptyHtml.indexOf('Gear Performance') !== -1,
      'a trip with nothing packed still renders the card honestly');

    // The fallbacks are the trip's own: membership through the normalized
    // lookups, weights through the shared estimator.
    const src = fs.readFileSync(path.join(__dirname, 'SummaryFullWidget.mjs'), 'utf8');
    t.assert(/_packedKeySet\(_getPackedState\(\)/.test(src) && /_packedKeyHas\(packedKeys, name\)/.test(src),
      'membership goes through the normalized lookups — a raw checklist[name] read reports a packed item as unpacked');
    t.assert(/_getGearItems, gearRowWeight/.test(src),
      'rows are resolved to real items and weighted by the SHARED estimator, so this card cannot state a different weight');
  });

  // ── De-duplication pass (user review of the Summary panel): the same facts
  //    were printed two or three times — the trip name (hero + recap), distance
  //    and duration (recap + big number + row), "complete" (badge + sentence),
  //    the activity (chip + desc) — and the stats card stated non-facts like
  //    "Camps 0 nights" on a day trip and "Elapsed 0m" beside a 2h duration.
  await tester.group('One statement per fact: no recap, no zero rows, plural-safe chips', (t) => {
    const complete = Date.now();
    const deployed = complete - 90 * 60000;
    const archived = {
      title: 'Ciudad Real Loop',
      origin: 'Ciudad Real, ES',
      // 0.084 days ≈ 2h: a DAY trip, so there is no camp night to state.
      activity: 'custom',
      customActivityName: 'Trail Running',
      durationDays: 0.084,
      distance: 10,
      days: { D1: { title: 'Day 1' } },
      missionParams: {
        title: 'Ciudad Real Loop', origin: 'Ciudad Real, ES', activity: 'custom',
        customActivityName: 'Trail Running', durationDays: 0.084, distance: 10,
      },
      startTs: deployed,
      endTs: complete,
      completedAt: complete,
    };
    const ctx = buildSandbox({
      state: 'complete',
      archivedTrip: archived,
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;

    const nameHits = html.split('Ciudad Real Loop').length - 1;
    t.assert(nameHits === 1,
      'the trip name is stated once (the hero), not again in a recap (got ' + nameHits + ')');
    t.assert(html.indexOf('sf-recap') === -1,
      'no recap strip repeats the hero name + the big distance + the duration row');
    t.assert(html.indexOf('badge-green">Completed') !== -1,
      'the Completed badge still states the outcome');
    t.assert(html.indexOf('Camps') === -1,
      'a day trip states no "Camps 0 nights" row');
    t.assert(html.indexOf('Planned duration') !== -1,
      'the planned length is named as such (the timeline owns "Elapsed")');

    // The activity chip names the saved custom activity, capitalised — an id
    // never leaks into the UI, and the chip is not lowercase "custom".
    t.assert(html.indexOf('>Trail Running<') !== -1 && html.indexOf('>custom<') === -1,
      'the activity chip states the saved name, capitalised (not the raw id)');

    // One journal day is singular.
    t.assert(/<b>1<\/b> journal day</.test(html) && html.indexOf('journal days') === -1,
      'a single journal day reads "1 journal day", not "1 journal days"');
    t.assert(html.indexOf('Custom · Ciudad Real') === -1,
      'the auto-composed record description no longer repeats the activity + origin');

    // A trip that started and finished inside the same minute states both
    // stamps but no "Elapsed 0m" — that contradicted its own duration row.
    const complete2 = Date.now();
    const ctx2 = buildSandbox({
      draft: DRAFT,
      state: 'complete',
      confirmState: {
        mission_deployed_at: String(complete2 - 20000),
        mission_completed_at: String(complete2),
      },
    });
    const slot2 = buildMockSlot();
    ctx2.window.mountSummaryFull(slot2, { draft: DRAFT });
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('🕐 Started') !== -1 && html2.indexOf('🏁 Finished') !== -1,
      'the timeline still states the stamps for a sub-minute trip');
    t.assert(html2.indexOf('⏳ Elapsed') === -1,
      'a sub-minute trip prints no "Elapsed 0m" row beside its duration');
  });

  await tester.group('Timeline parses legacy en-GB locale stamps day-first (server-restart bug)', (t) => {
    // User report: an active trip read "Started 30d 0h 0m" after a server
    // restart. Legacy writers stored mission_deployed_at as an en-GB locale
    // string ("06/09/2026 14:02"); new Date(str) is locale-dependent and a
    // US-locale browser parses it as June 9. The parser must read
    // DD/MM/YYYY day-first so a Sep 6 deploy → Sep 7 finish shows a 1d
    // elapsed, NOT a ~90-day fabricate.
    const ctx = buildSandbox({
      draft: DRAFT,
      state: 'complete',
      score: 88,
      confirmState: { mission_deployed_at: '06/09/2026 14:02', mission_completed_at: '07/09/2026 14:02' },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Sep 6 · 14:02') !== -1,
      'Started row shows the day-first date Sep 6 (got ' + html.slice(html.indexOf('🕐 Started'), html.indexOf('🕐 Started') + 60) + ')');
    t.assert(html.indexOf('Sep 7 · 14:02') !== -1, 'Finished row shows Sep 7');
    t.assert(html.indexOf('1d 0h 0m') !== -1,
      'elapsed is the REAL 24h gap between the locale stamps (got ' + html.slice(html.indexOf('⏳ Elapsed'), html.indexOf('⏳ Elapsed') + 60) + ')');
    t.assert(html.indexOf('90d') === -1 && html.indexOf('3m 0d') === -1,
      'no locale-ambiguity fabricate (June-9 mis-parse) leaks into the timeline');
  });

  await tester.group('Trip Stats card hides the timeline when no deploy stamp exists', (t) => {
    const ctx = buildSandbox({ draft: DRAFT, state: 'pre-deploy', score: 80, confirmState: {} });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Trip Stats') !== -1, 'stats card still renders');
    t.assert(html.indexOf('🕐 Started') === -1 && html.indexOf('⏳ Elapsed') === -1,
      'no timeline rows without a deploy stamp');
  });

  await tester.group('Active trip shows Started + elapsed so far, no Finished row', (t) => {
    // Deployed 90 minutes ago, still active → elapsed ~1h 30m, no finish.
    const deployed = Date.now() - 90 * 60000;
    const ctx = buildSandbox({
      draft: DRAFT,
      state: 'active',
      score: 85,
      confirmState: { mission_deployed_at: String(deployed) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('🕐 Started') !== -1 && html.indexOf('⏳ Elapsed') !== -1,
      'Started + Elapsed rows render while the trip is live');
    t.assert(html.indexOf('🏁 Finished') === -1,
      'no Finished row until the trip is completed');
    t.assert(/1h (29|30)m/.test(html), 'elapsed so far is the live gap since deploy');
  });

  await tester.group('Plugin gates: Gear hidden when gearManager off, Trip Score hidden when insights off', (t) => {
    // User request: the summary panel lives inside the briefing side panel,
    // so its plugin-owned cards must follow the same gates as the AT
    // arrange pass — with gearManager off there is no gear to report on.
    // Trip Score is insights-owned (canonical AT gate: hero ring +
    // slot-score-at hide when the `insights` plugin is off; the weather
    // plugin does NOT gate it because the score's intensity-heuristic
    // fallback keeps it meaningful with weather off). Trip Stats (base)
    // always renders.
    const ls = {};
    const ctx = buildSandbox({
      draft: Object.assign({}, DRAFT, { totalList: [{ name: 'Tent', weight: 2000, category: 'Shelter' }] }),
      state: 'active',
      score: 88,
      confirmState: { mission_deployed_at: '0', mission_completed_at: '1' },
    });
    ctx.window.localStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(ls, k) ? ls[k] : null; },
      setItem(k, v) { ls[k] = String(v); },
      removeItem(k) { delete ls[k]; },
    };

    // All plugins on → all three cards render (baseline).
    let slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    let html = slot._innerHTML;
    t.assert(html.indexOf('Gear Performance') !== -1 && html.indexOf('Trip Score') !== -1 && html.indexOf('Trip Stats') !== -1,
      'baseline: all three cards render with plugins on');

    // gearManager off → no Gear Performance card, others stay.
    ls['plugin_gearManager'] = 'false';
    slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    html = slot._innerHTML;
    t.assert(html.indexOf('Gear Performance') === -1 && html.indexOf('Dead weight') === -1,
      'gearManager off: Gear Performance card omitted (no gear data without it)');
    t.assert(html.indexOf('Trip Stats') !== -1, 'gearManager off: Trip Stats still renders');

    // insights off → no Trip Score ring, gear + stats stay.
    delete ls['plugin_gearManager'];
    ls['plugin_insights'] = 'false';
    slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    html = slot._innerHTML;
    t.assert(html.indexOf('Trip Score') === -1 && html.indexOf('sf-ring') === -1,
      'insights off: Trip Score ring omitted (Trip Score is insights-owned)');
    t.assert(html.indexOf('Gear Performance') !== -1 && html.indexOf('Trip Stats') !== -1,
      'insights off: Gear Performance + Trip Stats still render');

    // weather off (insights on) → Trip Score still renders (the canonical
    // AT gate ignores weather; the score's intensity-heuristic fallback
    // covers weather-off).
    delete ls['plugin_insights'];
    ls['plugin_weather'] = 'false';
    slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    html = slot._innerHTML;
    t.assert(html.indexOf('Trip Score') !== -1 && html.indexOf('sf-ring') !== -1,
      'weather off: Trip Score ring still renders (score is not weather-gated)');
    t.assert(html.indexOf('Gear Performance') !== -1 && html.indexOf('Trip Stats') !== -1,
      'weather off: Gear Performance + Trip Stats still render');
  });

  await tester.group('Trip Score breakdown reads the RECORDED deductions, never an invented split', (t) => {
    // The defect: six per-category /100 rows were derived from the total
    // (`ded * 0.3`, `* 0.15`, …), so a heat-only trip showed a Gear deduction
    // that never happened and the table contradicted the PDF, which prints the
    // record's real rows. The real rows live on the archived entry.
    const complete = Date.now();
    const deployed = complete - 3600000;
    const archived = {
      title: 'Ciudad Real Loop',
      activity: 'walk',
      durationDays: 1,
      score: 100, // stale total: its own rows add up to 23 (the trip scored 77)
      deductions: [
        { icon: '🌙', label: 'Night safety', val: 8 },
        { icon: '🔦', label: 'No headlamp', val: 10 },
        { icon: '🕷️', label: 'Tick season', val: 5 },
      ],
      missionParams: { title: 'Ciudad Real Loop', activity: 'walk', durationDays: 1 },
      startTs: deployed,
      endTs: complete,
      completedAt: complete,
    };
    const ctx = buildSandbox({
      state: 'complete',
      archivedTrip: archived,
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    // The real bridge (index-shell loads it) so the card reconciles the stale
    // total against the rows exactly as the app does.
    const trSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'trip-record.mjs'), 'utf8');
    const trSb = { console };
    trSb.window = {};
    vm.createContext(trSb);
    vm.runInContext(trSrc, trSb);
    ctx.window.TripRecord = trSb.window.TripRecord;
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Night safety') !== -1 && html.indexOf('No headlamp') !== -1 && html.indexOf('Tick season') !== -1,
      'the recorded rows render');
    t.assert(html.indexOf('−8') !== -1 && html.indexOf('−10') !== -1 && html.indexOf('−5') !== -1,
      'each row states its own deduction');
    t.assert(html.indexOf('−23') !== -1, 'the footer sums the recorded rows');
    t.assert(html.indexOf('>Weather</span>') === -1 && html.indexOf('>Nutrition</span>') === -1,
      'no invented Weather/Nutrition split');
    t.assert(html.indexOf('sf-ring-val">77<') !== -1,
      'the ring states the number the rows reproduce (100 - 23), not the stale total');

    // No recorded rows → no table at all: an invented split is worse than none.
    const bare = Object.assign({}, archived, { deductions: [], score: 64 });
    const ctx2 = buildSandbox({
      state: 'complete',
      archivedTrip: bare,
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    ctx2.window.TripRecord = trSb.window.TripRecord;
    const slot2 = buildMockSlot();
    ctx2.window.mountSummaryFull(slot2, {});
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('sf-subrow') === -1 && html2.indexOf('sf-ded-total') === -1,
      'no row table when the record has no deductions');
    t.assert(html2.indexOf('>64<') !== -1, 'the recorded score still renders');
  });

  await tester.group('Completed trip with no live draft falls back to the newest archived entry', (t) => {
    // User request: when the trip is finished the Trip Stats card must say
    // something about the JUST-finished trip — globalFinishMission clears
    // the live draft, so the widget reads the entry atArchiveCompletedTrip
    // wrote (title/distance/duration + the preserved start/finish stamps).
    const complete = Date.now();
    const deployed = complete - 3600000;
    const archived = {
      title: 'Sierra Loop',
      origin: 'Sierra',
      activity: 'hike',
      durationDays: 3,
      distance: 42,
      missionParams: { title: 'Sierra Loop', origin: 'Sierra', activity: 'hike', durationDays: 3, distance: 42 },
      startTs: deployed,
      endTs: complete,
      completedAt: complete,
    };
    const ctx = buildSandbox({
      state: 'complete',
      archivedTrip: archived,
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Load trip data to see stats.') === -1
      && html.indexOf('Load trip data to see your score.') === -1,
      'no demo/empty "Load trip data" copy on a completed trip');
    t.assert(html.indexOf('Sierra Loop') !== -1, 'the archived trip name renders in the hero');
    t.assert(html.indexOf('is complete') === -1 && html.indexOf('sf-recap') === -1,
      'no recap sentence repeats the name + distance the cards already state');
    t.assert(html.indexOf('>42.0</div>') !== -1 && html.indexOf('3 days') !== -1,
      'real distance + duration from the archived trip render');
    t.assert(html.indexOf('🏁 Finished') !== -1 && html.indexOf('⏳ Elapsed') !== -1,
      'real Started / Finished / Elapsed timeline renders from the preserved stamps');
    t.assert(html.indexOf('Trip Score') === -1 && html.indexOf('sf-ring') === -1,
      'no intensity-heuristic Trip Score ring is fabricated for a finished trip');
  });

  await tester.group('Completed trip shows a REAL persisted score when the archive carries one', (t) => {
    const complete = Date.now();
    const deployed = complete - 7200000;
    const archived = {
      title: 'Lake Loop',
      activity: 'walk',
      durationDays: 1,
      score: 91,
      missionParams: { title: 'Lake Loop', activity: 'walk', durationDays: 1, score: 91 },
      startTs: deployed,
      endTs: complete,
      completedAt: complete,
    };
    const ctx = buildSandbox({
      state: 'complete',
      score: 65, // heuristic fallback — must NOT be used once the trip is over
      archivedTrip: archived,
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('<span class="sf-ring-val">91</span>') !== -1,
      'archived REAL score (91) renders in the ring');
    t.assert(html.indexOf('<span class="sf-ring-val">65</span>') === -1
      && html.indexOf('<span class="sf-ring-val">85</span>') === -1,
      'the heuristic/fallback score never replaces the archived score');
  });

  await tester.group('Completed trip with NO archive still renders the completed card, not the demo text', (t) => {
    const complete = Date.now();
    const deployed = complete - 5400000;
    const ctx = buildSandbox({
      state: 'complete',
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Load trip data to see stats.') === -1,
      'no "Load trip data" placeholder when the trip is over');
    t.assert(html.indexOf('badge-green">Completed') !== -1 && html.indexOf('🏁 Finished') !== -1,
      'completed badge + real finish timeline still render');
    t.assert(html.indexOf('Trip Score') === -1 && html.indexOf('sf-ring') === -1,
      'no heuristic Trip Score ring without a real archived score');
  });

  await tester.group('Trip header card surfaces name/desc/photo/tags/destination/route/weather/pitch/journal', (t) => {
    // User request (summary audit): the summary panel is the single-pane trip
    // overview — it must lead with the trip's identity + plugin snapshots so
    // nothing the user entered is lost between the stats cards.
    const ctx = buildSandbox({
      draft: {
        title: 'Sierra Traverse',
        desc: 'Three days across exposed ridges with water at each pass.',
        destination: 'Granada',
        photoUrl: 'https://images.unsplash.com/photo-abc?w=700',
        tags: ['alpine', 'loop'],
        route: [{ lat: 36.7, lon: -3.9 }, { lat: 36.8, lon: -4.0 }, { lat: 36.9, lon: -4.1 }],
        weather: { current: { condition: 'Sunny', temp: 22 } },
        pitch: { score: 88, depart: '17:30', camp: '06:00' },
        journalDays: { D1: { title: 'Day 1' }, D2: { title: 'Day 2' } },
        activity: 'hike',
        durationDays: 3,
        distance: 42,
      },
      state: 'complete',
      score: 80,
      confirmState: {},
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('sf-hero-card') !== -1, 'header card renders');
    t.assert(html.indexOf('Sierra Traverse') !== -1, 'trip name renders');
    t.assert(html.indexOf('Three days across exposed ridges') !== -1, 'trip description renders');
    t.assert(/<div class="sf-hero-banner"><img src="https:\/\/images\.unsplash\.com\/photo-abc\?w=700"/.test(html), 'cover photo renders as a full-bleed banner img');
    t.assert(html.indexOf('sf-hero-banner-name') !== -1 && html.indexOf('sf-hero-banner-dest') !== -1,
      'trip name + destination overlay the photo banner (scrim-guarded contrast)');
    t.assert(html.indexOf('#alpine') !== -1 && html.indexOf('#loop') !== -1, 'tags render as #hashtags');
    t.assert(html.indexOf('📍 Granada') !== -1, 'destination renders (banner overlay)');
    t.assert(html.indexOf('3') !== -1 && html.indexOf('waypoints') !== -1, 'waypoint count renders');
    t.assert(html.indexOf('Sunny') !== -1 && html.indexOf('22') !== -1, 'weather snapshot renders');
    t.assert(html.indexOf('88/100') !== -1, 'pitch score renders');
    t.assert(html.indexOf('2') !== -1 && html.indexOf('journal days') !== -1, 'journal day count renders');
    // Header comes first — it is the overview anchor above the stats cards.
    t.assert(html.indexOf('sf-hero-card') < html.indexOf('Trip Stats'), 'header card renders above Trip Stats');
  });

  // User request: the trip name edited in the journal must show here too. The
  // draft's canonical name field is `tripName` (designer + Active Trip hero);
  // `title`/`name` are archived-record aliases, so a renamed draft must win
  // over a stale alias instead of rendering the old title.
  await tester.group('Trip header names the trip from draft.tripName (journal rename), not a stale title alias', (t) => {
    const ctx = buildSandbox({
      draft: { tripName: 'Leisurely Walk in Ciudad Real', title: 'Old Name', destination: 'Granada', activity: 'walk' },
      state: 'complete',
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Leisurely Walk in Ciudad Real') !== -1,
      'the draft tripName is the header name');
    t.assert(html.indexOf('Old Name') === -1,
      'a stale title alias never overrides the renamed trip');
  });

  // The designer's description is drafted as `notes`; an archived record
  // carries the same words as `desc`. The summary states it either way (user
  // request): it used to print only the archived alias, so a live trip's
  // description never appeared.
  await tester.group('Trip header states the trip description from the draft notes', (t) => {
    const ctx = buildSandbox({
      draft: {
        tripName: 'Sierra Loop', destination: 'Granada',
        notes: 'Resupply at White Pass, microspikes for the pass.',
      },
      state: 'complete',
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    t.assert(slot._innerHTML.indexOf('Resupply at White Pass') !== -1,
      'the drafted description renders in the summary header');
    t.assert(/sf-hero-desc[^>]*>[^<]*Resupply at White Pass/.test(slot._innerHTML),
      'and it renders in the header description slot');
  });

  // The journal announces a rename while the panel may already be mounted, so
  // the banner has to re-read the draft — a next-mount refresh is not enough.
  await tester.group('Trip header re-reads the draft when a rename is announced', (t) => {
    const draft = { tripName: 'Before Rename', destination: 'Granada', activity: 'walk' };
    const ctx = buildSandbox({ draft: draft, state: 'complete' });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    t.assert(slot._innerHTML.indexOf('Before Rename') !== -1, 'mount shows the current name');

    draft.tripName = 'After Rename';
    ctx.window.dispatchEvent(new ctx.window.CustomEvent('trip:renamed'));
    t.assert(slot._innerHTML.indexOf('After Rename') !== -1,
      'the mounted banner follows the rename (no remount needed)');
    t.assert(slot._innerHTML.indexOf('Before Rename') === -1,
      'the old name is gone from the banner');

    // Unmount releases the listener: a late rename must not render into a
    // detached panel (same leak contract as the used-state live sync).
    ctx.window.unmountSummaryFull(slot);
    const detached = slot._innerHTML;
    draft.tripName = 'After Unmount';
    ctx.window.dispatchEvent(new ctx.window.CustomEvent('trip:renamed'));
    t.assert(slot._innerHTML === detached, 'no rename render after unmount');
  });

  await tester.group('Trip header waypoint chip reads the canonical route.waypoints shape (designer container)', (t) => {
    // The trip designer stores draft.route as { waypoints: [...] } — the
    // header chip must unwrap the container, not expect a bare array
    // (review follow-up: the waypoint chip silently stayed empty).
    const ctx = buildSandbox({
      draft: {
        title: 'Canyon Loop',
        route: { waypoints: [{ lat: 36.7, lon: -3.9 }, { lat: 36.8, lon: -4.0 }, { lat: 36.9, lon: -4.1 }] },
        activity: 'hike',
        durationDays: 2,
        distance: 30,
      },
      state: 'active',
      score: 80,
      confirmState: { mission_deployed_at: String(Date.now()) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Canyon Loop') !== -1, 'trip name renders');
    t.assert(html.indexOf('3') !== -1 && html.indexOf('waypoints') !== -1,
      'waypoint count chip reads the nested route.waypoints array');
  });

  await tester.group('Trip header card drops unsafe cover URLs and hides when there is nothing to show', (t) => {
    // Unsafe URL (javascript:) must never become an <img> src; and a bare
    // stats-only draft (no name/desc/photo/tags/route/weather/pitch/journal)
    // must not render an empty header card.
    const ctx = buildSandbox({
      draft: {
        title: 'Bad Photo Trip',
        photoUrl: 'javascript:alert(1)',
        activity: 'hike',
        durationDays: 1,
        distance: 10,
      },
      state: 'active',
      score: 80,
      confirmState: { mission_deployed_at: String(Date.now()) },
    });
    let slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, {});
    let html = slot._innerHTML;
    t.assert(html.indexOf('src="javascript:') === -1 && html.indexOf('sf-hero-banner') === -1,
      'javascript: cover URL never renders as a banner img');
    // The trip's own IDENTITY is header-worthy (user report: a stats-only
    // header "showed only this … a bit dull"), so the activity renders as a
    // chip. What must NOT appear is a chip for a fact the draft does not hold —
    // the old lone 🌤️ emoji asserted weather the payload never had.
    t.assert(html.indexOf('Bad Photo Trip') !== -1, 'name renders');
    t.assert(html.indexOf('sf-hero-chip') !== -1 && html.indexOf('🥾') !== -1,
      'the trip activity renders as a header chip');
    t.assert(html.indexOf('🌤️') === -1 && html.indexOf('🧭') === -1 && html.indexOf('⛺') === -1,
      'no fabricated weather/route/pitch chips when the draft holds none');
  });

  // The Gear Performance card is the post-trip audit of the SAME used-state
  // map the pack writes: the dead-weight total, the per-item Used/Unused tag
  // and the closet-tagging action must all describe one source of truth.
  await tester.group('Gear Performance: dead weight + Used/Unused read the canonical used-state map', (t) => {
    const CLOSET = [
      { name: 'Tent', category: 'Shelter', weight: 1800 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    ];
    const gearCtx = (usedState) => buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Puffy Jacket': true }),
        'td_gear_used_state': JSON.stringify(usedState),
      },
    });
    // Everything packed and used → no dead weight, no Unused tag.
    const allUsed = gearCtx({ Tent: true, 'Puffy Jacket': true });
    allUsed.window.appDataStore = { getGearList: function () { return CLOSET.slice(); } };
    const s1 = buildMockSlot();
    allUsed.window.mountSummaryFull(s1, {});
    const h1 = s1._innerHTML;
    t.assert(h1.indexOf('Puffy Jacket') !== -1, 'the gear performance card lists closet items');
    t.assert(h1.indexOf('Unused') === -1,
      'an all-used pack states no Unused item (and no dead-weight tip)');
    t.assert(/Dead weight<\/span><span class="v">None</.test(h1),
      'an all-used pack reports Dead weight: None');

    // One packed item marked unused → 450 g of dead weight and an Unused tag.
    const oneUnused = gearCtx({ 'Puffy Jacket': false });
    oneUnused.window.appDataStore = { getGearList: function () { return CLOSET.slice(); } };
    const s2 = buildMockSlot();
    oneUnused.window.mountSummaryFull(s2, {});
    const h2 = s2._innerHTML;
    t.assert(/Dead weight<\/span><span class="v">450 g</.test(h2),
      'the Dead weight row is the unused PACKED item weight (450 g), not a row weight');
    t.assert(h2.indexOf('Unused') !== -1, 'the unused packed item is tagged Unused');
    t.assert(h2.indexOf('sf-tag-unused-closet') !== -1,
      'the low-utilization tip (and its closet-tagging action) appears');
    // The seam is CONSUMED, not shadowed: the widget did not rebind it.
    t.assert(oneUnused.sandbox._getUsedState === oneUnused.coreUsedState,
      'the panel did not rebind GearPackCore\'s used-state seam while loading '
        + '(a private reader would shadow it with a different function)');

    // The twin-key regression this migration exists to prevent: the checklist
    // stores the key the item was packed under, the closet row carries its own
    // name. A raw `checklist[name] === true` read reports a ticked item as
    // unpacked, so the card called dead-weight "None" while the Gear Pack showed
    // the item packed. The normalized seam must agree across the two spellings.
    const twin = buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: {
        // packed under a decorated key; the closet row has no suffix
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': true, Tent: true }),
        'td_gear_used_state': JSON.stringify({ 'Puffy Jacket 🧥': false, Tent: true }),
      },
    });
    twin.window.appDataStore = { getGearList: function () { return CLOSET.slice(); } };
    const sTwin = buildMockSlot();
    twin.window.mountSummaryFull(sTwin, {});
    const hTwin = sTwin._innerHTML;
    t.assert(/Dead weight<\/span><span class="v">450 g</.test(hTwin),
      'a twin-spelled packed item still counts as packed (and its dead weight is real)');
    t.assert(hTwin.indexOf('Puffy Jacket') !== -1 && hTwin.indexOf('Unused') !== -1,
      'the unused twin-keyed item is tagged Unused, not "Not packed"');

    // A legacy ARRAY-shaped checklist heals through the seam. The retired
    // private reader passed it through (`typeof [] === 'object'`), so every
    // name lookup missed and the card reported nothing packed.
    const legacy = buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: {
        'td_gear_checklist': JSON.stringify(['Tent', 'Puffy Jacket']),
        'td_gear_used_state': JSON.stringify({ Tent: true, 'Puffy Jacket': false }),
      },
    });
    legacy.window.appDataStore = { getGearList: function () { return CLOSET.slice(); } };
    const sLegacy = buildMockSlot();
    legacy.window.mountSummaryFull(sLegacy, {});
    const hLegacy = sLegacy._innerHTML;
    t.assert(/Dead weight<\/span><span class="v">450 g</.test(hLegacy),
      'a legacy array checklist is healed by the seam, so packed items still count');
  });

  // "It always says no gear items loaded" (user report). The card answered
  // "what is in the pack" with the CHECKLIST alone — one of THREE statements
  // the pack makes. A pack built by the planner (`packed: true` on the mission
  // totalList) or by ghost-packing (a recommendation packed without a closet
  // twin) never writes `td_gear_checklist`, so every such trip rendered the
  // empty state while the Gear Pack beside it showed a full pack. The three
  // membership sources are now ONE seam (`gearPackPackedKeySet`).
  await tester.group('Gear Performance populates from every pack record, not just the checklist', (t) => {
    // 1. A pack recorded by the PLANNER — no checklist key anywhere.
    const plan = buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: { 'td_gear_used_state': JSON.stringify({}) },
    });
    plan.window.lastApiResult = {
      totalList: [
        { name: 'Tarp', category: 'Shelter', weight: 320, packed: true },
        { name: 'Stove', category: 'Cook', weight: 210, packed: true },
      ],
    };
    const sPlan = buildMockSlot();
    plan.window.mountSummaryFull(sPlan, {});
    const hPlan = sPlan._innerHTML;
    t.assert(hPlan.indexOf('No gear items loaded.') === -1,
      'a pack recorded by the planner does not render the empty state');
    t.assert(hPlan.indexOf('Tarp') !== -1 && hPlan.indexOf('Stove') !== -1,
      'both planned pack items are listed');
    t.assert(hPlan.indexOf('2 items') !== -1,
      'the badge counts the two packed rows (not 0)');

    // 2. A GHOST-packed placeholder: packed for speed without a closet twin.
    //    The card used to filter these out entirely, so a row the user
    //    explicitly ticked was invisible here and present in the Gear Pack.
    const ghost = buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: {
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
        'td_gear_used_state': JSON.stringify({ 'Down Parka': false }),
      },
    });
    const sGhost = buildMockSlot();
    ghost.window.mountSummaryFull(sGhost, {});
    const hGhost = sGhost._innerHTML;
    t.assert(hGhost.indexOf('No gear items loaded.') === -1,
      'a ghost-packed placeholder does not render the empty state');
    t.assert(hGhost.indexOf('Down Parka') !== -1,
      'the placeholder the user packed is listed');
    t.assert(/Dead weight<\/span><span class="v">450 g/.test(hGhost),
      'the placeholder carries its recorded pack weight into the dead-weight total');

    // 3. No pack record at all AND no `appDataStore`: the old last-resort read
    //    asked only that store, so the card was empty whenever the closet was
    //    held by the other seam. The owner's union (mission ∪ owned closet)
    //    is the fallback now.
    const noStore = buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Headlamp', category: 'Electronics', weight: 90 }]),
      },
    });
    t.assert(typeof noStore.window.appDataStore === 'undefined',
      'precondition: this case has NO appDataStore, which is what it is about');
    const sNoStore = buildMockSlot();
    noStore.window.mountSummaryFull(sNoStore, {});
    const hNoStore = sNoStore._innerHTML;
    t.assert(hNoStore.indexOf('No gear items loaded.') === -1 && hNoStore.indexOf('Headlamp') !== -1,
      'with no appDataStore the card still populates from the owner\'s closet union');

    // 4. One weight, one seam. The card read `item.weight` raw, so a typed
    //    override was ignored here while the Gear Pack and the Weight
    //    Breakdown both used it. `gearResolvedWeight` is the one seam.
    const seam = buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_gear_used_state': JSON.stringify({ Tent: true }),
        'td_gear_pack_weight_overrides': JSON.stringify({ Tent: 2500 }),
      },
    });
    seam.window.appDataStore = { getGearList: function () { return [{ name: 'Tent', category: 'Shelter', weight: 1800 }]; } };
    const sSeam = buildMockSlot();
    seam.window.mountSummaryFull(sSeam, {});
    const hSeam = sSeam._innerHTML;
    // 2500 g through `_sfWtLabel` — the same two-step every weight in this card
    // (and the pack) prints, so an override reads exactly as the pack states it.
    t.assert(/Total pack weight<\/span><span class="v">2\.50 kg/.test(hSeam),
      'the pack total honours a typed weight override (the seam), not the raw closet weight');
  });

  await tester.group('dead weight live-syncs with the Gear Pack modal (no remount)', (t) => {
    // The reported gap: marking an item unused in the Gear Pack's dead-weight
    // modal re-rendered THAT modal, while this card kept its old total until a
    // full panel remount — so the two surfaces stated different dead weight
    // about one pack. GearPackCore announces `td:gear-used-changed` from the
    // single writer; this card re-reads and swaps its own node.
    const CLOSET = [
      { name: 'Tent', category: 'Shelter', weight: 1800 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    ];
    // A slot that models the DOM contract the live-sync path uses: the panel
    // and its gear card, plus a parent that records the swap.
    const buildSyncSlot = function () {
      const state = { swaps: [], tagBtn: null, panelHtml: '' };
      const parent = {
        replaceChild(next, old) {
          state.swaps.push({ next: next, old: old });
          state.panelHtml = String((next && next._html) || '');
        },
      };
      const card = { parentNode: parent, _html: '<div data-sf-gear-card="1">OLD</div>' };
      const panel = {
        _html: '',
        querySelector(sel) {
          if (sel === '[data-sf-gear-card]') return card;
          if (sel === '#sf-tag-unused-closet') return state.tagBtn;
          return null;
        },
      };
      const slot = {
        _innerHTML: '',
        get innerHTML() { return this._innerHTML; },
        set innerHTML(v) { this._innerHTML = String(v); },
        querySelector(sel) { return sel === '#sf-panel' ? panel : null; },
        querySelectorAll() { return []; },
      };
      state.slot = slot;
      state.panel = panel;
      return state;
    };

    // 1. Mount first, then let the REAL Core toggle drive everything: the card
    // must follow the actual write, not a hand-fired event.
    const sync = buildSandbox({
      draft: { title: 'Ridge Trek', activity: 'hike', durationDays: 2, distance: 24 },
      state: 'complete',
      score: 82,
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Puffy Jacket': true }),
        'td_gear_used_state': JSON.stringify({ Tent: true, 'Puffy Jacket': true }),
      },
    });
    sync.window.appDataStore = { getGearList: function () { return CLOSET.slice(); } };
    t.assert(sync.dispatched('td:gear-used-changed') === 0,
      'nothing is announced before anything writes the used state');

    const dom = buildSyncSlot();
    sync.window.mountSummaryFull(dom.slot, {});
    const htmlBefore = dom.slot._innerHTML;
    t.assert(/Dead weight<\/span><span class="v">None</.test(htmlBefore),
      'before the toggle the card reports no dead weight');
    const panelNodeBefore = dom.slot.querySelector('#sf-panel');
    dom.panel._html = htmlBefore;
    t.assert(dom.swaps.length === 0, 'nothing is swapped before a write happens');

    // The modal's path: it calls Core's toggle. The OWNER announces, so the
    // card learns about it without knowing the modal exists.
    sync.sandbox._toggleUsedState('Puffy Jacket');
    t.assert(JSON.parse(sync.storage['td_gear_used_state'])['Puffy Jacket'] === false,
      'the toggle wrote the used-state map');
    t.assert(sync.dispatched('td:gear-used-changed') === 1,
      'the OWNER announces the write, so every reader can sync without knowing the writers');
    t.assert(dom.swaps.length === 1,
      'the announcement swaps exactly the gear card (got ' + dom.swaps.length + ' swaps)');
    t.assert(/Dead weight<\/span><span class="v">450 g</.test(dom.panelHtml),
      'the swapped card states the NEW dead weight without a remount');
    t.assert(/Unused/.test(dom.panelHtml),
      'the swapped card re-tags the item Unused');
    t.assert(dom.slot.querySelector('#sf-panel') === panelNodeBefore,
      'the panel node itself is untouched — only its card was replaced');

    // The reverse direction too: a second toggle has to be picked up, or the
    // sync would only ever work once.
    sync.sandbox._toggleUsedState('Puffy Jacket');
    t.assert(dom.swaps.length === 2, 'the card follows every toggle, not just the first');
    t.assert(/Dead weight<\/span><span class="v">None</.test(dom.panelHtml),
      'marking the item used again clears the dead weight');

    // 2. The re-rendered card's own action is re-bound. A listener left on the
    // replaced node would make the button look present and do nothing.
    const rebind = buildSyncSlot();
    const rebindTagBtn = { textContent: '', style: {}, disabled: false, _handlers: {},
      addEventListener(t2, fn) { this._handlers[t2] = fn; } };
    rebind.tagBtn = rebindTagBtn;
    sync.window.mountSummaryFull(rebind.slot, {});
    rebind.panel._html = rebind.slot._innerHTML;
    sync.sandbox._toggleUsedState('Puffy Jacket');
    t.assert(rebind.swaps.length === 1, 'the card was re-rendered');
    t.assert(rebind.panel.querySelector('#sf-tag-unused-closet') === rebindTagBtn,
      'the card re-queries its tag button after the swap');
    t.assert(typeof rebindTagBtn._handlers.click === 'function',
      'the closet-tagging action is re-bound on the fresh card (not left on the replaced node)');

    // 3. The listener is RELEASED on unmount. Without this every mount/unmount
    // cycle leaks a listener holding a detached slot, and a later toggle
    // re-renders into a panel nobody can see.
    t.assert(sync.listenerCount('td:gear-used-changed') === 1,
      'one live-sync listener while mounted (the second mount replaced the first)');
    sync.window.unmountSummaryFull(dom.slot);
    sync.window.unmountSummaryFull(rebind.slot);
    t.assert(sync.listenerCount('td:gear-used-changed') === 0,
      'unmount releases the used-state listener (no leak across remounts)');
  });

  // User request: the trip's WATER & FOOD plan belongs on the trip summary —
  // per person and per animal, with the optional stature/life stage behind a
  // personalised figure stated on the row. It reads the shared hydration
  // engine, so the card cannot disagree with the planner or the Gear Pack.
  await tester.group('Water & Food card states the trip plan, per member', (t) => {
    const trip = {
      origin: 'Sierra', activity: 'hike', durationDays: 3, distance: 42,
      participants: [
        { id: 'ada', name: 'Ada', type: 'person', weight: 80, selected: true, height: 160, age: 45, sex: 'female' },
        { id: 'kid', name: 'Sam', type: 'person', weight: 40, selected: true, height: 140, age: 12, sex: 'male' },
        { id: 'bo', name: 'Bo', type: 'person', weight: 80, selected: true },
        { id: 'rex', name: 'Rex', type: 'pet', weight: 25, selected: true, lifeStage: 'puppy', icon: '🐾' },
      ],
    };
    const ctx = buildSandbox({ draft: trip, state: 'pre-deploy' });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: trip });
    const html = slot._innerHTML;

    // SINGLE SOURCE first: the card\'s figures are the engine\'s own output for
    // this draft, computed independently in the sandbox — so every literal
    // asserted below is derived from the engine rather than re-typed.
    const engine = ctx.sandbox.calculateScenario(ctx.sandbox.tripDraftScenario(trip));

    t.assert(html.indexOf('Water & Food') !== -1, 'the Water & Food card renders');
    t.assert(html.indexOf('💧 Water to carry') !== -1 && html.indexOf('🍲 Food to carry') !== -1,
      'it states the water and food to carry');
    t.assert(html.indexOf('🔥 Energy needed') !== -1 && html.indexOf('⚡ Electrolyte tabs') !== -1,
      'and the energy and electrolyte figures');
    t.assert(html.indexOf(String(engine.people.length + engine.pets.length) + ' in party') !== -1,
      'the badge states the party size (' + (engine.people.length + engine.pets.length) + ')');
    t.assert(html.indexOf(engine.tripDays + ' days · ' + Math.round(engine.activeHours / engine.tripDays) + ' h walking a day') !== -1,
      'and the multi-day plan is stated in days, not in a clamped hour window');

    // Each member gets a line (the icon is its own span, so the name is the
    // assertion — a name-only needle would also match another member\'s sub-line).
    ['You', 'Ada', 'Sam', 'Bo', 'Rex'].forEach((who) => {
      t.assert(html.indexOf('sf-mbr-name">' + who + '<') !== -1, 'a line for ' + who);
    });
    t.assert(/sf-mbr-val">\d+\.\d L · [\d,]+ kcal/.test(html), 'each line states litres and kcal');

    // The stated inputs are shown on the row, and the chip says whether they
    // were USED — a listed age must never imply it moved the number.
    t.assert(html.indexOf('160 cm · 45 years · Female') !== -1, 'Ada\'s stated inputs are listed');
    t.assert(html.indexOf('140 cm · 12 years · Male') !== -1, 'so are Sam\'s');
    t.assert(html.indexOf('personalised') !== -1, 'a refined member reads personalised');
    t.assert(html.indexOf('standard estimate') !== -1,
      'and a stated-but-unusable one (under-18) reads standard estimate, not personalised');
    t.assert(html.indexOf('Puppy') !== -1, 'the animal\'s life stage is listed');
    t.assert(html.indexOf('sf-mbr-sub"> \u00b7') === -1, 'no empty sub-line is emitted');

    // A member who stated NOTHING gets no chip and no sub-line: an unanswered
    // question keeps the standard estimate and is not nagged about here.
    const boRow = /sf-mbr-name">Bo<([\s\S]*?)sf-mbr-val/.exec(html);
    t.assert(boRow && boRow[1].indexOf('sf-mbr-sub') === -1 && boRow[1].indexOf('sf-mbr-chip') === -1,
      'a member who stated nothing has no chip and no inputs line');

    t.assert(html.indexOf(engine.totalWater.toFixed(1) + ' L') !== -1,
      'water to carry matches the engine (' + engine.totalWater.toFixed(1) + ' L)');
    t.assert(html.indexOf(engine.foodKg.toFixed(2) + ' kg') !== -1,
      'food to carry matches the engine (' + engine.foodKg.toFixed(2) + ' kg)');
    // The two same-weight people prove the personalisation reaches the CARD:
    // Ada stated her stature, Bo did not, and Ada\'s line is the lower one.
    const adaKcal = Number((/sf-mbr-name">Ada<[\s\S]*?sf-mbr-val">[\d.]+ L · ([\d,]+) kcal/.exec(html) || [])[1].replace(/,/g, ''));
    const boKcal = Number((/sf-mbr-name">Bo<[\s\S]*?sf-mbr-val">[\d.]+ L · ([\d,]+) kcal/.exec(html) || [])[1].replace(/,/g, ''));
    t.assert(adaKcal > 0 && boKcal > 0 && adaKcal < boKcal,
      'the refined member\'s line is lower than the flat-rate member\'s at equal weight (' + adaKcal + ' < ' + boKcal + ')');
    // The animal is NOT folded into a person\'s figure, and carries its stage.
    t.assert(/sf-mbr-name">Rex<[\s\S]*?Puppy/.test(html), 'the animal\'s line carries its life stage');

    // A solo trip still renders (one member line), and one with no stated
    // length renders NO card rather than a default four-hour plan.
    const soloDraft = { origin: 'Sierra', activity: 'hike', durationDays: 2 };
    const solo = buildSandbox({ draft: soloDraft });
    const soloSlot = buildMockSlot();
    solo.window.mountSummaryFull(soloSlot, { draft: soloDraft });
    t.assert(soloSlot._innerHTML.indexOf('Water & Food') !== -1
      && soloSlot._innerHTML.indexOf('1 in party') !== -1,
      'a solo overnight trip states its own single-member plan');
    t.assert(soloSlot._innerHTML.indexOf('sf-mbr-chip') === -1,
      'and a solo traveler who stated nothing gets no chip at all');

    const noLengthDraft = { origin: 'Sierra', activity: 'hike' };
    const noLength = buildSandbox({ draft: noLengthDraft });
    const noLengthSlot = buildMockSlot();
    noLength.window.mountSummaryFull(noLengthSlot, { draft: noLengthDraft });
    t.assert(noLengthSlot._innerHTML.indexOf('Water & Food') === -1,
      'a draft that states no trip length shows no plan (never a 4h default dressed as the trip)');

    // And with no nutrition config at all the card is omitted, not zero-filled.
    const noCfg = buildSandbox({ draft: trip, nutritionConfig: null });
    const noCfgSlot = buildMockSlot();
    noCfg.window.mountSummaryFull(noCfgSlot, { draft: trip });
    t.assert(noCfgSlot._innerHTML.indexOf('Water & Food') === -1,
      'an unavailable config omits the card instead of publishing zeros');
  });

  // User request: on a FINISHED trip the summary stops showing the live-plan
  // Water & Food card and the score's "View breakdown" link. Both belong to a
  // trip that is still happening: the plan is the planner's CURRENT pick list
  // (the record's own half lives behind the archived HNP review door), and the
  // breakdown link opens the LIVE Score panel, which has nothing left to
  // measure once the trip is closed. The recorded score and Trip Stats stay.
  await tester.group('a finished trip hides the live-plan card and the breakdown link', (t) => {
    const trip = { origin: 'Sierra', activity: 'hike', durationDays: 3, distance: 42, score: 88 };
    const closed = buildSandbox({
      draft: trip,
      state: 'complete',
      score: 88,
      confirmState: { mission_deployed_at: '1', mission_completed_at: '2' },
    });
    const slot = buildMockSlot();
    closed.window.mountSummaryFull(slot, { draft: trip });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Water & Food') === -1,
      'no Water & Food card on a finished trip');
    t.assert(html.indexOf('sf-detail-btn') === -1 && html.indexOf('View breakdown') === -1,
      'no "View breakdown" link — the live Score panel has nothing left to measure');
    t.assert(html.indexOf('Trip Score') !== -1 && html.indexOf('88/100') !== -1,
      'the RECORDED score itself still renders');
    t.assert(html.indexOf('Trip Stats') !== -1, 'and Trip Stats is untouched');

    // The live trip keeps both — this is a property of the trip being over, not
    // a permanent removal from the widget.
    const live = buildSandbox({ draft: trip, state: 'active', score: 88 });
    const liveSlot = buildMockSlot();
    live.window.mountSummaryFull(liveSlot, { draft: trip });
    const liveHtml = liveSlot._innerHTML;
    t.assert(liveHtml.indexOf('Water & Food') !== -1,
      'a live trip still states its water & food plan');
    t.assert(liveHtml.indexOf('sf-detail-btn') !== -1,
      'and still offers the score breakdown');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
}

runTests();
