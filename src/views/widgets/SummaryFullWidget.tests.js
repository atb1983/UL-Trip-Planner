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
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement() { return { setAttribute() {}, appendChild() {} }; }, head: { appendChild() {} } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(gearPackCoreSrc), sb, { filename: 'GearPackCore.mjs' });
  // The core's used-state seam as it stands BEFORE the widget source runs. A
  // private copy in the panel would REBIND this name while evaluating, so
  // identity after the load is a behavioural (not regex) proof that the panel
  // consumes the seam instead of shadowing it.
  const coreUsedState = sb._getUsedState;
  vm.runInContext(stripEsm(mjsSrc), sb);
  return { sandbox: sb, window: win, storage: storage, coreUsedState: coreUsedState };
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
    t.assert(/\.sf-recap /.test(mjsSrc),
      'the finished-trip recap strip is styled (.sf-recap)');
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
    t.assert(html.indexOf('Sierra Loop') !== -1 && html.indexOf('is complete') !== -1,
      'Trip Stats leads with the finished trip recap ("Sierra Loop is complete")');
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
    t.assert(html.indexOf('is complete') !== -1 && html.indexOf('🏁 Finished') !== -1,
      'completed card + real finish timeline still render');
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
    // Stats-only draft with nothing header-worthy: the name still renders
    // (it is the anchor), but no fabricated chips appear.
    t.assert(html.indexOf('Bad Photo Trip') !== -1, 'name renders');
    t.assert(html.indexOf('sf-hero-chip') === -1, 'no fabricated header chips when data is absent');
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

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
}

runTests();
