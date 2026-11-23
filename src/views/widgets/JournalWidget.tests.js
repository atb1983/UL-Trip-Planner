/**
 * JournalWidget.tests.js — Unit tests for the main canvas Trip Journal widget.
 *
 * Run: node src/views/widgets/JournalWidget.tests.js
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

const mjsSrc = fs.readFileSync(path.join(__dirname, 'JournalWidget.mjs'), 'utf8');
// The REAL service (the ONE day-key -> calendar-date seam) for the day-nav group.
const serviceSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'JournalService.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _listeners: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    },
    dispatchEvent(event) {
      const fns = this._listeners[event.type] || [];
      fns.forEach(fn => fn(event));
    },
    querySelectorAll(sel) {
      return [];
    },
    querySelector(sel) {
      return null;
    }
  };
  return slot;
}

// Only the trip-name field is answered by this slot: the editor's input handler
// (`state.tripName = this.value; _saveState(state)`) is the smallest real save
// path, so a test can drive an edit without a DOM.
function buildInteractiveSlot() {
  const slot = buildMockSlot();
  const els = {};
  slot.querySelector = function (sel) {
    if (sel !== '#trip-name-input') return null;
    if (!els[sel]) {
      els[sel] = {
        _h: {},
        value: '',
        addEventListener(type, fn) { this._h[type] = fn; },
        fire(type) { const fn = this._h[type]; if (fn) fn.call(this, { type: type, target: this }); },
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        setAttribute() {}, getAttribute() { return ''; }, focus() {}, closest() { return null; }
      };
    }
    return els[sel];
  };
  slot._els = els;
  return slot;
}

function buildSandbox(storage) {
  storage = storage || {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; }
    },
    WidgetRegistry: { register() {} },
    console: console,
  };
  const sb = {
    console: console,
    document: {
      querySelector() { return null; },
      createElement() { return { setAttribute() {}, textContent: '', appendChild() {}, remove() {} }; },
      head: { appendChild() {} }
    },
    window: win,
  };
  const ctx = vm.createContext(sb);
  return ctx;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('JournalWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'has no ESM import statements for legacy inlining');
    t.assert(/window\.mountJournalWidget\s*=/.test(mjsSrc), 'mount function attached to window.mountJournalWidget');
    t.assert(/WidgetRegistry\.register\('Journal'/.test(mjsSrc), 'registered as Journal in WidgetRegistry');
    // Shared finish-preview first (window.atShowFinishPreview), legacy
    // compact confirm only when the preview didn't open (early/headless) —
    // a finish action can never silently skip confirmation.
    t.assert(/atShowFinishPreview\(\{ onFinish: _doFinish \}\)/.test(mjsSrc),
      'the Complete Trip action opens the shared full-summary preview first');
    t.assert(mjsSrc.indexOf("else if (!_previewShown && typeof window.globalShowConfirmDialogV2 === 'function')") !== -1 &&
      mjsSrc.indexOf('title: \'Complete Trip\'') !== -1, 'the Complete Trip confirm falls back to globalShowConfirmDialogV2 (no silent skip)');
  });

  // User request (2026-09-18): "D1 ... we need to add a subtext 'Sat 19'". The
  // day nav says which day it is, from the ONE date seam, and never fabricates a
  // weekday when the trip carries no start.
  await tester.group('day nav: each day carries its calendar date from the shared seam', (t) => {
    function mountNav(props) {
      const store = {
        td_active_trip_journal: JSON.stringify({
          version: 1, tripName: 'T', tripDesc: '', tripPhotoUrl: '',
          activeDay: 'D0', days: { D0: {}, D1: {} },
        }),
      };
      const sb = buildSandbox(store);
      vm.runInContext(stripEsm(serviceSrc), sb);
      vm.runInContext(stripEsm(mjsSrc), sb);
      const slot = buildMockSlot();
      sb.window.mountJournalWidget(slot, props);
      return slot._innerHTML;
    }

    // 2026-09-19 is a Saturday; D1 is the next day.
    const withStart = mountNav({ mode: 'edit', tripObj: { startDate: '2026-09-19T07:00' } });
    t.assert(withStart.indexOf('<span class="day-btn-date">Sat 19</span>') !== -1,
      'D0 renders its calendar date (Sat 19) next to the day number');
    t.assert(withStart.indexOf('<span class="day-btn-date">Sun 20</span>') !== -1,
      'D1 renders the FOLLOWING day, not the trip start');
    t.assert(withStart.indexOf('aria-label="Day 1 · Sat 19"') !== -1,
      'the date is in the accessible name too (the pill is one 44px target)');
    t.assert(withStart.indexOf('<span class="day-btn-lbl">Day 1</span>') !== -1,
      'the day number keeps its own line');

    // No trip start -> no date, and the nav still renders every day.
    const noStart = mountNav({ mode: 'edit' });
    t.assert(noStart.indexOf('day-btn-date') === -1,
      'a trip without a readable start shows NO date (never a fabricated weekday)');
    t.assert(noStart.indexOf('data-day="D1"') !== -1,
      'and the day buttons still render');
  });

  // A finished trip's live journal is cleared at finish, so the wrap hub opens
  // the editor with the RECORD's own journal. The editor must render that
  // state — never the live key (another trip's log) and never an empty day.
  await tester.group('mountJournalWidget: a supplied journal state is what the editor renders', (t) => {
    const store = {
      td_active_trip_journal: JSON.stringify({
        version: 1, tripName: 'Other Trip', tripDesc: '', tripPhotoUrl: '',
        activeDay: 'D0', days: { D0: { notes: 'Another trip\u2019s log' } },
      }),
    };
    const sb = buildSandbox(store);
    vm.runInContext(stripEsm(serviceSrc), sb);
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, {
      mode: 'edit',
      fullPanel: true,
      journal: {
        tripName: 'Sierra Sur',
        activeDay: 'D1',
        days: {
          D0: { notes: 'First day notes', rating: 4 },
          D1: { notes: 'Cold night, warm pasta', rating: 5, distance: 12.5 },
        },
      },
    });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Cold night, warm pasta') !== -1,
      'the record day\u2019s notes are in the editor');
    t.assert(html.indexOf('Another trip\u2019s log') === -1,
      'the live key is NOT the source when a journal is supplied (no other trip leaks in)');
    t.assert(html.indexOf('Active Day Log (Day 2)') !== -1,
      'the record\u2019s activeDay is the day it opens on (Day 2)');
    t.assert(html.indexOf('data-day="D1"') !== -1,
      'every record day is in the day nav');
  });

  // USER REQUEST: an edit made after the trip finished must land in the TRIP's
  // record, not only in the live journal key (which is the next trip's).
  await tester.group('mountJournalWidget: an edit over an archived record is written back into it', (t) => {
    const store = {};
    const sb = buildSandbox(store);
    vm.runInContext(stripEsm(serviceSrc), sb);
    vm.runInContext(stripEsm(mjsSrc), sb);
    const writes = [];
    sb.window.atUpdateArchivedTrip = function (next, prev) { writes.push({ next: next, prev: prev }); return 1; };
    const record = {
      timestamp: 4242,
      title: 'Sierra Sur',
      days: { D0: { notes: 'Arrival day' } },
      journal: { days: { D1: { notes: 'Cold night, warm pasta' } } },
    };
    const slot = buildInteractiveSlot();
    sb.window.mountJournalWidget(slot, {
      mode: 'edit',
      fullPanel: true,
      activeDay: 'D1',
      journal: { activeDay: 'D1', days: { D1: { notes: 'Cold night, warm pasta' } } },
      _archiveEntry: record,
    });

    const nameInput = slot._els['#trip-name-input'];
    t.assert(!!nameInput, 'the editor wired its trip name field');
    if (nameInput) { nameInput.value = 'Sierra Sur \u2014 Day 1'; nameInput.fire('input'); }

    t.assert(writes.length === 1, 'one save hands the record back exactly once');
    const next = writes[0] && writes[0].next;
    t.assert(!!next && next.timestamp === 4242,
      'the record keeps its identity (replaced in place, never duplicated)');
    t.assert(!!next && next.journal && next.journal.days && next.journal.days.D1 &&
      next.journal.days.D1.notes === 'Cold night, warm pasta',
      'the edited day reaches the finish path\u2019s home (journal.days)');
    t.assert(!!next && next.days && next.days.D0 && next.days.D0.notes === 'Arrival day',
      'a day that lived in the top-level map survives the write');
    t.assert(!!next && next.days && next.days.D1,
      'and the edited day is consolidated into the top-level map too');
    t.assert(!!next && next.journal.tripName === 'Sierra Sur \u2014 Day 1',
      'the edit that triggered the save is in the record');
    t.assert(!!next && next.title === 'Sierra Sur \u2014 Day 1',
      'a rename also retitles the record (history, summary and wrap cards read it)');
    t.assert(!!next && typeof next.editedAfterTripAt === 'number' && next.editedAfterTripAt > 0,
      'the record is stamped edited after the trip (an invisible correction is not allowed)');
    const live = store.td_active_trip_journal ? JSON.parse(store.td_active_trip_journal) : null;
    t.assert(!!live && live.tripName === 'Sierra Sur \u2014 Day 1',
      'the live journal still saves exactly as before');

    // A LIVE MOUNT HAS NO RECORD: nothing is written back, ever.
    writes.length = 0;
    const liveSlot = buildInteractiveSlot();
    sb.window.mountJournalWidget(liveSlot, { mode: 'edit', fullPanel: true });
    const liveName = liveSlot._els['#trip-name-input'];
    if (liveName) { liveName.value = 'Live Trip'; liveName.fire('input'); }
    t.assert(writes.length === 0, 'a live trip\u2019s save never touches an archived record');
  });

  // User request: the trip-name field in the journal is the TRIP's name. The
  // Active Trip hero and the Trip Summary banner read the canonical designer
  // draft, so a rename here must land there too — saving only the journal key
  // left the hero showing the old name.
  await tester.group('mountJournalWidget: a journal rename reaches the canonical trip draft', (t) => {
    const store = {
      td_shell_designer_draft: JSON.stringify({
        origin: 'Granada', activity: 'walk', startDate: '2026-11-08T06:00',
        tripName: 'Old Name', tripNameAuto: true,
      }),
    };
    const sb = buildSandbox(store);
    vm.runInContext(stripEsm(serviceSrc), sb);
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildInteractiveSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit', fullPanel: true });
    const nameInput = slot._els['#trip-name-input'];
    t.assert(!!nameInput, 'the editor wired its trip name field');
    nameInput.value = 'Leisurely Walk in Ciudad Real';
    nameInput.fire('input');

    const draft = JSON.parse(store.td_shell_designer_draft);
    t.assert(draft.tripName === 'Leisurely Walk in Ciudad Real',
      'the typed name is the draft tripName (the hero\u2019s source)');
    t.assert(draft.tripNameAuto === false,
      'a typed name is no longer the designer auto-seed');
    t.assert(draft.origin === 'Granada' && draft.startDate === '2026-11-08T06:00',
      'the rest of the draft is untouched');
    const live = JSON.parse(store.td_active_trip_journal);
    t.assert(live.tripName === 'Leisurely Walk in Ciudad Real',
      'the journal\u2019s own save still happens');
  });

  // The Weather card is the trip's forecast, stated (user request: "fill this
  // in with the forecast data available"). A live mount reads the mission
  // payload the app already fetched — the same source the archived record
  // carries — and only BLANKS are filled, so a user's own reading stays.
  // A night at camp is what this card asks about, so a same-day trip does not
  // show it (user request: "show this section if overnight trip") — and the
  // TOC entry follows the card, so nothing jumps at a section that is gone.
  await tester.group('Pitch & Camp Comfort renders only on an overnight trip', (t) => {
    const dayTrip = buildSandbox({
      td_shell_designer_draft: JSON.stringify({ activity: 'walk', durationDays: 0.3, origin: 'Ciudad Real' })
    });
    vm.runInContext(stripEsm(mjsSrc), dayTrip);
    const s1 = buildMockSlot();
    dayTrip.window.mountJournalWidget(s1, { mode: 'edit' });
    t.assert(s1._innerHTML.indexOf('data-sec-key="pitch"') === -1,
      'a same-day trip hides the Pitch card');
    t.assert(s1._innerHTML.indexOf('href="#sec-10"') === -1,
      'and its TOC entry goes with it');
    t.assert(s1._innerHTML.indexOf('data-sec-key="weather"') !== -1,
      'the rest of the editor still renders');

    const overnighter = buildSandbox({
      td_shell_designer_draft: JSON.stringify({ activity: 'hike', durationDays: 2, origin: 'Ciudad Real' })
    });
    vm.runInContext(stripEsm(mjsSrc), overnighter);
    const s2 = buildMockSlot();
    overnighter.window.mountJournalWidget(s2, { mode: 'edit' });
    t.assert(s2._innerHTML.indexOf('data-sec-key="pitch"') !== -1,
      'an overnight trip keeps the card');
    t.assert(s2._innerHTML.indexOf('href="#sec-10"') !== -1,
      'and its TOC entry');
  });

  // User report: the Hydration & Nutrition plan's Water Carry row said 0.4 L
  // while the journal's Water row said 0.5 L for the same trip. The pack row is
  // derived from the SCENARIO's human share; the card now reads that same
  // figure instead of the draft's stored `hydrationTarget`, which nothing
  // writes any more.
  await tester.group('section 9: the water plan states the pack row\u2019s figure', (t) => {
    const store = {
      td_shell_designer_draft: JSON.stringify({ activity: 'hike', durationDays: 0.1, hydrationTarget: 0.5 }),
    };
    const sb = buildSandbox(store);
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.HydrationScenarioCalculator = {
      tripDraftScenario: (d) => d,
      calculate: () => ({ totalWater: 0.6, humanWater: 0.4, petWater: 0.2, waterPerDay: 0.6, tripDays: 1 }),
    };
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    t.assert(/Plan 0\.4 L/.test(html),
      'the water delta states the plan\u2019s human share (0.4 L), the number the pack row shows');
    t.assert(html.indexOf('Plan 0.5 L') === -1,
      'the stored hydrationTarget does not override the live plan');
    t.assert(html.indexOf('Plan 0.6 L') === -1,
      'and the human + pets total is not presented as one person\u2019s water');
  });

  // User report: the Weather card read "Not set" with "No forecast recorded"
  // beside it over a trip whose Conditions card was already forecasting. A live
  // journal now reads the forecast the DESIGNER cached, through the service's
  // one seam — so the two surfaces can only state one forecast.
  await tester.group('section 7: a live trip opens on the designer\u2019s cached forecast', (t) => {
    const sb = buildSandbox({
      td_shell_designer_draft: JSON.stringify({ destination: 'Luciana', origin: 'Madrid' }),
    });
    vm.runInContext(stripEsm(serviceSrc), sb);
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.AppCache = {
      get: function (method, key) {
        return (method === 'getCurrentWeather' && key === 'Luciana')
          ? { temp: 10, tempMin: 4, tempMax: 12, condition: 'Clouds' } : null;
      },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    t.assert(/class="pill-btn active" data-actual-weather="Mixed"/.test(html),
      'the cached condition lights its pill (Clouds \u2192 Mixed)');
    t.assert(/id="jw-min-temp-slider"[^>]*value="4"/.test(html)
      && /id="jw-max-temp-slider"[^>]*value="12"/.test(html),
      'the cached low/high fill both sliders');
    t.assert(/jw-weather-badge">Forecast</.test(html),
      'the badge says Forecast \u2014 a prefill is not a log');
    t.assert(html.indexOf('No forecast recorded') === -1,
      'and the delta box no longer claims there was no forecast');
  });

  await tester.group('Weather card: the live payload forecast fills its blank rows', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.lastApiResult = {
      weather: { daily: [{ peak: { temp: 19, condition: 'Mixed' }, cold: { temp: 7 } }] }
    };
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('No forecast recorded') === -1,
      'the payload forecast reaches the Weather card (no "No forecast recorded")');
    t.assert(/id="jw-min-temp-slider"[^>]*value="7"/.test(html)
      && /id="jw-max-temp-slider"[^>]*value="19"/.test(html),
      'the temperature sliders open on the forecast low/high');
    t.assert(/id="jw-weather-badge"[^>]*>Forecast</.test(html),
      'the badge says the reading is a forecast, not the user\u2019s log');
  });

  await tester.group('mountJournalWidget: 1:1 mockup structure with collapsible TOC, trip banner, 1-tap chips, 9 chromatic cards', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;

    t.assert(html.indexOf('trip-name-input') !== -1, 'renders editable trip title input');
    t.assert(html.indexOf('trip-desc-input') !== -1, 'renders editable trip description textarea');
    t.assert(html.indexOf('trip-photo-url-input') !== -1, 'renders editable cover photo url input');
    t.assert(html.indexOf('trip-cover-preview') !== -1, 'renders cover photo preview');
    t.assert(html.indexOf('jw-toc-sidebar-el') !== -1, 'renders chromatic TOC sidebar');
    t.assert(html.indexOf('jw-toc-collapse-btn') !== -1, 'renders collapsible TOC toggle button');
    t.assert(html.indexOf('ql-chips-wrap') !== -1, 'renders 1-tap quick log chips');
    t.assert(html.indexOf('star-picker-grp') !== -1, 'renders accessible star picker group');
    t.assert(html.indexOf('sec-1') !== -1, 'renders sec-1 vibe & rating');
    t.assert(html.indexOf('sec-2') !== -1, 'renders sec-2 activity');
    t.assert(html.indexOf('sec-3') !== -1, 'renders sec-3 moments');
    t.assert(html.indexOf('sec-4') !== -1, 'renders sec-4 crew');
    t.assert(html.indexOf('sec-5') !== -1, 'renders sec-5 links & photos');
    t.assert(html.indexOf('link-provider-select') !== -1, 'renders link provider select');
    t.assert(html.indexOf('link-add-btn') !== -1, 'renders link add button');
    t.assert(html.indexOf('sec-6') !== -1, 'renders sec-6 story');
    t.assert(html.indexOf('sec-7') !== -1, 'renders sec-7 weather');
    t.assert(html.indexOf('sec-8') !== -1, 'renders sec-8 gear delta');
    t.assert(html.indexOf('sec-9') !== -1, 'renders sec-9 hydration');
    // User request: nutrition lives inside the Hydration & Springs card
    // (calories / food weight rows prefilled from the plan).
    t.assert(html.indexOf('jw-calories-slider') !== -1
      && html.indexOf('jw-protein-slider') === -1
      && html.indexOf('jw-food-slider') !== -1
      && html.indexOf('Nutrition') !== -1,
      'hydration card renders the nutrition rows without protein');
  });

  // User report: section 9 rendered with the Hydration & Nutrition plugin OFF,
  // never mentioned the meals those sliders are seeded from, and had no
  // plan-vs-actual delta although section 8 does. It IS that plan's surface, so
  // it is gated on that plugin id (not 'hydration', which is a weather sidebar
  // tab and would be always-true), and the plan's own numbers are stated.
  // User request: "prefill the forecast data if available (min and max temp and
  // the condition (rainy, gust etc))". The card used to open with four empty
  // controls over a day the planner had already forecast.
  await tester.group('section 7: opens prefilled from the forecast', (t) => {
    const sb = buildSandbox({
      td_active_trip_journal: JSON.stringify({
        version: 1, activeDay: 'D0',
        days: { D0: { predictedCondition: 'Rainy', predictedMinTemp: '6', predictedMaxTemp: '17' } },
      }),
    });
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    t.assert(/class="pill-btn active" data-actual-weather="Rain"/.test(html),
      'the forecast condition lights its pill (Rainy → Rain)');
    t.assert(/class="pill-btn active" data-actual-weather="(Clear|Mixed|Gusts)"/.test(html) === false,
      'and no other pill is lit');
    t.assert(/id="jw-min-temp-slider"[^>]*value="6"/.test(html),
      'the forecast low prefills the slider');
    t.assert(/id="jw-max-temp-slider"[^>]*value="17"/.test(html),
      'the forecast high prefills the slider');
    t.assert(/jw-weather-badge">Forecast</.test(html),
      'the badge says Forecast — a prefill is not a log, so it never reads Done');
  });

  // User report: the card read "No forecast recorded" with four empty controls
  // while its badge said "Forecast" — an empty STRING counted as a prefill.
  // And a finished record's own snapshot now fills the card (user request:
  // "we need to fill in this with the real conditions").
  await tester.group('section 7: empty predicted fields are not a forecast; a record seeds its conditions', (t) => {
    const sb = buildSandbox({
      td_active_trip_journal: JSON.stringify({
        version: 1, activeDay: 'D0',
        days: { D0: { predictedCondition: '', predictedMinTemp: '', predictedMaxTemp: '' } },
      }),
    });
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    t.assert(/jw-weather-badge">Not set/.test(html),
      'empty predicted fields render Not set, never a fake Forecast badge');

    // A finished trip's record carries the captured snapshot: the editor opens
    // with that trip's own condition and temperatures.
    const sb2 = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb2);
    const slot2 = buildMockSlot();
    sb2.window.mountJournalWidget(slot2, {
      mode: 'edit',
      journal: { activeDay: 'D0', days: { D0: {} } },
      _archiveEntry: {
        timestamp: 4242,
        missionParams: { weather: { current: { condition: 'Rain', temp: 14, lo: 5 } } },
      },
    });
    const html2 = slot2._innerHTML;
    t.assert(/class="pill-btn active" data-actual-weather="Rain"/.test(html2),
      'the record condition lights its pill');
    t.assert(/id="jw-min-temp-slider"[^>]*value="5"/.test(html2),
      'the record low prefills the slider');
    t.assert(/id="jw-max-temp-slider"[^>]*value="14"/.test(html2),
      'the record high prefills the slider');
    t.assert(/jw-weather-badge">Forecast</.test(html2),
      'A prefill is still not a log — the badge stays Forecast');
  });

  // User request: section 7 (Weather: Forecast vs Actual) got the same amber
  // plan-vs-actual box the Gear and Hydration cards use, so the two temperature
  // sliders say how far the day landed from the forecast.
  await tester.group('section 7: forecast vs actual gets the shared plan-vs-actual box', (t) => {
    t.assert(/function _weatherPlanVsActual\(dd, d\)/.test(mjsSrc),
      'the sentence and the deviation come from one seam');
    t.assert(/predictedMinTemp/.test(mjsSrc) && /predictedMaxTemp/.test(mjsSrc),
      '…which compares the planner-seeded forecast, not a second reading');
    t.assert(/_tt\('No forecast recorded/.test(mjsSrc),
      'a day with no forecast states that instead of inventing a delta');
    t.assert(/function _updateWeatherDelta\(\)/.test(mjsSrc),
      'the box is recomputed on input, not only at mount');
    t.assert(/'actualMinTemp'[\s\S]{0,120}_updateWeatherDelta\)/.test(mjsSrc)
      && /'actualMaxTemp'[\s\S]{0,120}_updateWeatherDelta\)/.test(mjsSrc),
      'both temperature sliders pass it as their after-edit hook');

    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('jw-weather-delta-msg') !== -1 && html.indexOf('jw-weather-delta-badge') !== -1,
      'the weather card renders the shared delta box');
    t.assert(/jw-gear-delta-box jw-hyd-delta">\s*<span id="jw-weather-delta-msg"/.test(html),
      '…inside the same box class the gear card uses');

    // Inside the 2°C band the box states the DELTA, not the verdict (user
    // request: "show the delta against the seeded forecast instead of saying
    // 'On plan'"). "On plan" read the same for a day that landed +1°C and one
    // that landed on the seed, which is the number this box exists to give.
    const weatherFn = mjsSrc.slice(mjsSrc.indexOf('function _weatherPlanVsActual'),
      mjsSrc.indexOf('// Section 8: Gear Weight Sliders & Delta'));
    // The verdict is gone from the CODE (the comment above the seam still quotes
    // the request that removed it).
    t.assert(!/_tt\('On plan'/.test(weatherFn) && /_tt\('On forecast'/.test(weatherFn)
      && /var deltaTxt/.test(weatherFn),
      'the weather box states the schedule verdict in one word, and the number lives in the badge');
    // …and the same spelling reaches both the sentence and the badge. The day
    // here landed exactly on the seeded forecast, so the hidden number is 0.
    const deltaSb = buildSandbox({
      td_active_trip_journal: JSON.stringify({
        version: 1, activeDay: 'D0',
        days: { D0: { predictedMinTemp: '5', predictedMaxTemp: '14', actualMinTemp: '5', actualMaxTemp: '14' } },
      }),
    });
    vm.runInContext(stripEsm(mjsSrc), deltaSb);
    const deltaSlot = buildMockSlot();
    deltaSb.window.mountJournalWidget(deltaSlot, { mode: 'edit' });
    const deltaMsg = (deltaSlot._innerHTML.match(/id="jw-weather-delta-msg">([^<]*)/) || [])[1] || '';
    // User request 2026-11-20: the line was too verbose — it repeated the
    // badge's delta and printed the forecast range twice.
    t.assert(/On forecast/.test(deltaMsg) && deltaMsg.indexOf('\u2192') === -1
      && deltaMsg.indexOf('Forecast') === -1,
      'a day on the seed reads one short sentence, with no duplicated range (got: ' + deltaMsg + ')');
    t.assert(/id="jw-weather-delta-badge">0\u00B0C</.test(deltaSlot._innerHTML),
      '…and the badge carries the same number');
  });

  await tester.group('section 9: gated on the Hydration & Nutrition plugin, and states the plan it belongs to', (t) => {
    t.assert(/_pluginEnabled\('hydrationNutrition'\)/.test(mjsSrc),
      'the section is gated on the canonical hydrationNutrition plugin id');
    t.assert(!/_pluginEnabled\('hydration'\)/.test(mjsSrc),
      '…and not on "hydration", which is a sidebar tab, not a plugin');
    t.assert(/hydration: _hydrationOn/.test(mjsSrc),
      'the gate reaches the editor\'s visibility pass');
    t.assert(/if \(opts\.hydration === false\) hidden\.hydration = 1;/.test(mjsSrc),
      '…which removes the card when the plugin is off');
    t.assert(/function _hydrationPlanTargets\(record\)/.test(mjsSrc),
      'the plan\'s numbers come from one seam (_hydrationPlanTargets)');
    t.assert(/record\.review && record\.review\.hnp/.test(mjsSrc),
      '…and over an archived trip that seam reads the record\'s own plan first');
    t.assert(/HydrationScenarioCalculator/.test(mjsSrc) && /MealLibrary/.test(mjsSrc),
      '…read through the scenario + meal-library seams, not a private copy');

    // The canonical model must agree: a card that is not on screen cannot be
    // part of the completeness denominator.
    const sbModel = buildSandbox({});
    vm.runInContext(stripEsm(serviceSrc), sbModel);
    const S = sbModel.window.JournalService || sbModel.JournalService || null;
    t.assert(!!S && typeof S.sectionStatusForDay === 'function', 'JournalService is reachable in the sandbox');
    if (S) {
      const off = S.sectionStatusForDay({}, (id) => id !== 'hydrationNutrition');
      t.assert(off.sections.filter((s) => s.key === 'hydration').length === 0,
        'with the plugin off the Hydration section leaves the canonical model');
      t.assert(off.total === 9, '…and the denominator drops with it (9, not 10)');
      const on = S.sectionStatusForDay({}, () => true);
      const hyd = on.sections.filter((s) => s.key === 'hydration')[0];
      t.assert(!!hyd && hyd.num === 9, 'with the plugin on it still anchors at #sec-9');
    }

    // Real output, with the plan seams stubbed: the meals block names the
    // picks and the delta states plan vs logged.
    const store = {
      td_shell_designer_draft: JSON.stringify({ activity: 'backpacking', durationDays: 2, hydrationTarget: 3.2 }),
    };
    const sb = buildSandbox(store);
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.HydrationScenarioCalculator = {
      tripDraftScenario: (d) => d,
      calculate: () => ({ totalWater: 3.2, electrolytes: 3, humanCalories: 2400, protein: 80, foodKg: 1.2 }),
    };
    sb.window.MealLibrary = {
      surfaceTripKey: () => 'trip:1',
      getSelection: () => ({ oats: 2 }),
      listLibrary: () => [{ id: 'oats', en: { name: 'Overnight Oats' }, icon: '🥣', kcal: 400, grams: 120 }],
    };
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('jw-hyd-meals') !== -1 && /Overnight Oats/.test(html),
      'the card names the meals the plan picked');
    t.assert(/1 meal · 2 servings · 2400 kcal/.test(html),
      '…with the plan\'s own servings and energy');
    t.assert(html.indexOf('jw-hyd-delta-msg') !== -1
      && /Plan 3\.2 L · nothing logged yet/.test(html),
      'the water delta states the plan before the day is logged');
    t.assert(html.indexOf('jw-cal-delta-msg') !== -1 && /2400 kcal/.test(html),
      'and the energy delta states the plan\'s kcal target');
    t.assert(/jw-gear-delta-val/.test(html), 'both use the gear card\'s delta box');
    // Live: the delta handler exists and both plan sliders are wired to it.
    t.assert(/function _updateHydDeltas\(\)/.test(mjsSrc),
      'the delta is recomputed on input, not only at mount');
    t.assert(/'waterConsumed'[\s\S]{0,90}_updateHydDeltas\)/.test(mjsSrc)
      && /'nutritionCalories'[\s\S]{0,90}_updateHydDeltas\)/.test(mjsSrc),
      'both plan-driven sliders pass it as their after-edit hook');

    // THE CREATED TRIP'S BUCKET FIRST (user report: the card said "No meals
    // picked — choose them in the Hydration & Nutrition planner" over a trip
    // that HAD a plan). The panel writes picks under `tdReadCreatedDraft`'s key;
    // the raw designer draft fingerprints differently once a field is edited,
    // so a card that only asked that bucket read the plan as blank.
    const sbPick = buildSandbox(store);
    vm.runInContext(stripEsm(mjsSrc), sbPick);
    sbPick.window.tdReadCreatedDraft = () => ({ tripId: '42', startDate: '2026-10-30' });
    sbPick.window.HydrationScenarioCalculator = {
      tripDraftScenario: (d) => d,
      calculate: () => ({ totalWater: 3.2 }),
    };
    const asked = [];
    sbPick.window.MealLibrary = {
      surfaceTripKey: (d) => (d && d.tripId ? 'id:' + d.tripId : 'draft:current'),
      getSelection: (k) => { asked.push(k); return k === 'id:42' ? { oats: 1 } : {}; },
      listLibrary: () => [{ id: 'oats', en: { name: 'Overnight Oats' }, icon: '🥣' }],
    };
    const slotPick = buildMockSlot();
    sbPick.window.mountJournalWidget(slotPick, { mode: 'edit' });
    t.assert(asked[0] === 'id:42', 'the created trip\'s bucket is asked first (got ' + asked.join(', ') + ')');
    t.assert(/Overnight Oats/.test(slotPick._innerHTML),
      '…and its picks name the meals, instead of reading the plan as blank');
  });

  await tester.group('mountJournalWidget: mode === summary renders compact read-only summary card', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'summary' });
    const html = slot._innerHTML;

    t.assert(html.indexOf('journal-summary-card') !== -1, 'renders compact summary card');
    t.assert(html.indexOf('jsc-cover-banner') !== -1, 'renders cover photo banner');
    t.assert(html.indexOf('jsc-days-row') !== -1, 'renders day pills row');
    t.assert(html.indexOf('jsc-sparkline-strip') !== -1, 'renders elevation sparkline strip');
    t.assert(html.indexOf('jsc-highlight-box') !== -1, 'renders highlight quote snippet');
    t.assert(html.indexOf('jsc-metrics-grid') !== -1, 'renders metrics grid');
    t.assert(html.indexOf('jsc-cta-link') !== -1, 'renders inspect in panel CTA');
  });

  await tester.group('unmountJournalWidget: clears innerHTML', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'has content when mounted');

    sb.window.unmountJournalWidget(slot);
    t.assert(slot.innerHTML === '', 'cleared after unmount');
  });

  // User request: the journal editor mounted as the full-panel (Edit Journal
  // modal main canvas) must NOT duplicate the surface chrome — the modal has
  // its own title bar + footer, so the generic widget header (.w-h), the
  // Progressive TOC sidebar, and the Finish Trip strip are all omitted.
  await tester.group('mountJournalWidget: fullPanel mode drops the generic header, TOC sidebar and Finish Trip strip', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit', fullPanel: true });
    const html = slot._innerHTML;

    t.assert(html.indexOf('jw-full-panel') !== -1, 'renders the chrome-less jw-full-panel wrapper');
    t.assert(html.indexOf('jw-layout-full-panel') !== -1, 'layout carries the single-column full-panel class');
    t.assert(html.indexOf('class="w-h"') === -1, 'omits the generic widget header (.w-h)');
    t.assert(html.indexOf('jw-toc-sidebar-el') === -1, 'omits the Progressive TOC sidebar');
    t.assert(html.indexOf('jw-toc-collapse-btn') === -1, 'omits the TOC collapse toggle');
    t.assert(html.indexOf('jw-finish-mission-btn') === -1 && html.indexOf('Ready to wrap up') === -1,
      'omits the Finish Trip strip');
    t.assert(html.indexOf('trip-name-input') !== -1, 'still renders the editable trip title input');
    t.assert(html.indexOf('ql-chips-wrap') !== -1, 'still renders the 1-tap quick log chips');
    t.assert(html.indexOf('trip-photo-random-btn') !== -1, 'renders the 🎲 random cover photo button');
  });

  // User request: 1-Tap Quick Log chips must be relevant to the trip's own
  // properties (activity, overnight camping, hydration plan, forecast). No
  // trip context → the full default pool; a known short dry cycling trip →
  // no Summit/Camp/Rain/Spring chips, but the cycling climb chip appears.
  await tester.group('mountJournalWidget: quick-log chips derive from the trip draft + forecast', (t) => {
    // 1. No draft anywhere → default pool stays available.
    const sb0 = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb0);
    const slot0 = buildMockSlot();
    sb0.window.mountJournalWidget(slot0, { mode: 'edit', fullPanel: true });
    const html0 = slot0._innerHTML;
    t.assert(html0.indexOf('⚡ Good Vibe') !== -1 && html0.indexOf('⛺ Camp Pitched') !== -1 &&
      html0.indexOf('🌧️ Rain Started') !== -1,
      'no trip context: default quick-log pool renders');

    // 2. Short, dry, non-camping cycling trip → only relevant chips.
    const sb1 = buildSandbox({ 'td_shell_designer_draft': JSON.stringify({ activity: 'cycling', durationDays: 0.2 }) });
    vm.runInContext(stripEsm(mjsSrc), sb1);
    const slot1 = buildMockSlot();
    sb1.window.mountJournalWidget(slot1, { mode: 'edit', fullPanel: true });
    const html1 = slot1._innerHTML;
    t.assert(html1.indexOf('🚵 Long Climb Done') !== -1, 'cycling trip offers the climb chip');
    t.assert(html1.indexOf('🏔️ Summit Reached') === -1, 'no summit chip for a cycling trip');
    t.assert(html1.indexOf('⛺ Camp Pitched') === -1, 'no camp chip for a short non-camping trip');
    t.assert(html1.indexOf('🌧️ Rain Started') === -1, 'no rain chip for a dry forecast');

    // 3. Rainy multi-day backpacking trip with a hydration plan → wet/overnight/plan chips.
    const sb2 = buildSandbox({
      'td_shell_designer_draft': JSON.stringify({ activity: 'backpacking', durationDays: 2, hydrationTarget: 4 }),
      'td_active_trip_journal': JSON.stringify({ version: 1, tripName: '', tripDesc: '', tripPhotoUrl: '', activeDay: 'D0', days: { D0: { predictedCondition: 'Rain' } } }),
    });
    vm.runInContext(stripEsm(mjsSrc), sb2);
    const slot2 = buildMockSlot();
    sb2.window.mountJournalWidget(slot2, { mode: 'edit', fullPanel: true });
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('🏔️ Summit Reached') !== -1, 'backpacking trip offers the summit chip');
    t.assert(html2.indexOf('⛺ Camp Pitched') !== -1, 'overnight trip offers the camp chip');
    t.assert(html2.indexOf('💧 Cold Spring Refill') !== -1, 'hydration-plan trip offers the spring chip');
    t.assert(html2.indexOf('🌧️ Rain Started') !== -1, 'rain-forecast trip offers the rain chip');
  });

  // User request: clicking a quick-log chip must log a moment. The chips are
  // wired by CONTAINER delegation (bound first) so a chip tap always adds a
  // moment even if a later unrelated binding fails.
  await tester.group('JournalWidget.mjs: quick-log chips are bound via container delegation', (t) => {
    t.assert(/quickChipsWrap\.addEventListener\('click'/.test(mjsSrc),
      'chip clicks delegate on the #ql-chips-wrap container');
    t.assert(/closest\('\.ql-chip'\)/.test(mjsSrc),
      'delegation resolves the tapped .ql-chip');
    t.assert(!/querySelectorAll\('#ql-chips-wrap \.ql-chip'\)\.forEach/.test(mjsSrc),
      'no stale per-chip direct binding remains (would double-log)');
  });

  // Journal polish (user batch): moments first, pitch section, autofill,
  // tag suggestions, gear delta copy, default-expanded + synced companion.
  await tester.group('mountJournalWidget: moments-first order, headers, autofill, tags, pitch, gear delta', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;

    const iMom = html.indexOf('data-sec-key="moments"');
    const iVibe = html.indexOf('data-sec-key="vibe"');
    const iAct = html.indexOf('data-sec-key="activity"');
    t.assert(iMom !== -1 && iMom < iVibe && iVibe < iAct,
      'Trail Moments renders FIRST (section 1), vibe second, activity third');
    t.assert(html.indexOf('tint-1-cyan') !== -1 && html.indexOf('tint-2-blue') !== -1 && html.indexOf('tint-3-indigo') !== -1,
      '1–3 recolored to position (moments cyan, vibe blue, activity indigo)');
    t.assert(html.indexOf('sec-10') !== -1 && html.indexOf('tint-10-slate') !== -1 && html.indexOf('data-sec-key="pitch"') !== -1,
      'pitch & camp comfort section renders (sec-10, slate)');
    t.assert(html.indexOf('jw-autofill-btn') !== -1 && html.indexOf('assets/svg/robot.svg') !== -1,
      'purple robot Autofill button renders in the top bar');
    t.assert(html.indexOf('jw-tags-box') !== -1 && html.indexOf('jw-story-badge') !== -1,
      'story section offers tags UI + status badge');
    t.assert(html.indexOf('jw-gear-delta-msg') !== -1 && html.indexOf('_gearDeltaMsg') === -1,
      'gear delta box exposes a live message span');
    t.assert(html.indexOf('jcard expandable collapsed') === -1,
      'sections default expanded (no collapsed class in template)');
    t.assert(html.indexOf('class="chevron" aria-hidden="true">▾</span>') !== -1,
      'every section header carries the collapse chevron');
    t.assert(html.indexOf('jw-sleep-row') !== -1, 'sleep row is marked for day-trip gating');
    t.assert(html.indexOf('moments-count-badge') !== -1 && html.indexOf('sec-1') !== -1 && html.indexOf('sec-9') !== -1,
      'all 9 core sections still render with ids');
    t.assert(html.indexOf('sec-11') === -1 && html.indexOf('tint-11-red') === -1 && html.indexOf('data-sec-key="hazards"') === -1,
      'Hazards Encountered section (sec-11) is removed from the journal canvas (user request)');
    t.assert(html.indexOf('custom-hazard-input') === -1 && html.indexOf('jw-hazard-chips') === -1,
      'hazard chips + free-text add affordances are gone with the section');
  });

  await tester.group('JournalWidget.mjs: static source contracts (persist toggles, side-card sync, plugin gates)', (t) => {
    t.assert(/function _persistCollapseState\(\)/.test(mjsSrc), 'collapse toggles persist per day');
    t.assert(/CustomEvent\('journal:saved'/.test(mjsSrc), 'editor dispatches journal:saved so the companion side card stays in sync');
    t.assert(/CustomEvent\('trip:renamed'/.test(mjsSrc),
      'a rename announces trip:renamed so the summary banner re-reads the draft');
    t.assert(/data-sec-key=\"crew\"/.test(mjsSrc), 'crew section carries semantic key for plugin gating');
    t.assert(/_journalApplyEditorTweaks\(slotEl/.test(mjsSrc), 'runtime pass applies plugin gates + day-trip sleep removal');
    t.assert(/_tripIsDayTrip\(/.test(mjsSrc), 'day-trip detection gates the sleep question');
    t.assert(/function _momentCtx\(/.test(mjsSrc) && /function _momentMetaHtml\(/.test(mjsSrc),
      'moment location/date context + meta helpers exist');
    t.assert(/newM = \{ id: _generateId\('mom'\)[^}]*location: ctx\.location/.test(mjsSrc),
      'logged moments carry the best-effort location + date from trip context');
    t.assert(/moment-meta/.test(mjsSrc) && /_momentMetaHtml\(m\.location, m\.date\)/.test(mjsSrc),
      'moment rows render the location/date meta inline');
  });

  // User request: the purple Autofill must fill a blank day from the
  // editor's OWN canonical pill options so the re-rendered day actually
  // highlights the picked pill (the old code stored lowercase
  // 'high'/'low'/'solid' crew morale, which no pill matched, and never
  // picked a mood or cover photo).
  await tester.group('JournalWidget.mjs: autofill picks canonical options (vibe/crew/weather/photo)', (t) => {
    t.assert(/MOOD_OPTS\s*=\s*\['Great', 'Good', 'Okay', 'Tired'\]/.test(mjsSrc),
      'autofill can choose a vibe from the same mood pills the editor renders');
    t.assert(/CREW_OPTS\s*=\s*\['Fired Up', 'Solid Pace', 'Relaxed', 'Fatigued'\]/.test(mjsSrc),
      'crew-morale autofill uses the canonical pill labels (no stale low/solid/high values)');
    t.assert(!/crewMorale\s*=\s*moodHi\s*\?\s*'high'/.test(mjsSrc),
      "lowercase crew-morale autofill ('high'/'low'/'solid') is gone");
    t.assert(/WEATHER_OPTS\s*=\s*\['Clear', 'Mixed', 'Rain', 'Gusts'\]/.test(mjsSrc),
      'weather autofill picks from the canonical condition pills');
    t.assert(/JOURNAL_COVER_POOL/.test(mjsSrc) && /state\.tripPhotoUrl\s*=\s*_pickOne\(JOURNAL_COVER_POOL\)/.test(mjsSrc),
      'autofill sets a random cover photo from the curated pool when none is set');
    t.assert(/dayData\.mood\s*=\s*mood/.test(mjsSrc),
      'autofill writes a picked vibe onto the day (pill highlights on remount)');
    t.assert(/_pickOne\(\[?'?['\w\s']*\]?\)?/.test(mjsSrc),
      'autofill draws varied picks through a shared _pickOne helper');
    t.assert(/\/great\|epic\//.test(mjsSrc),
      'energy/notes bands still branch on the picked mood');
    // User request: autofill must fill the Pitch Guide rows (ground/wind/
    // noise/sleep) from the editor's own PITCH_ROW_DEFS when the pitch
    // plugin is on, and prefer the forecast's predicted weather over random.
    t.assert(/_pitchOn && \(!dayData\.pitchGround \|\| !dayData\.pitchWind \|\| !dayData\.pitchNoise \|\| !dayData\.pitchSleep\)/.test(mjsSrc),
      'autofill fills the Pitch Guide section when the pitch plugin is on');
    t.assert(/PITCH_ROW_DEFS\[pr\]\.field/.test(mjsSrc),
      'autofill pitch rows come from the canonical PITCH_ROW_DEFS');
    t.assert(/dayData\.actualCondition = dayData\.predictedCondition \|\| _pickOne\(WEATHER_OPTS\)/.test(mjsSrc),
      'autofill weather prefers the forecast-seeded predicted condition');
    t.assert(/dayData\.actualMinTemp = dayData\.predictedMinTemp != null \? dayData\.predictedMinTemp/.test(mjsSrc),
      'autofill temps prefer the forecast-seeded predicted min/max');
  });

  // User request: "carry the trip forecast into the Journal Summary". The card
  // stated the walk, the pack delta and the water, but not the sky the day was
  // planned for — the trip's own premise. Same doors as the editor's Weather
  // card, so the two cannot describe different forecasts.
  await tester.group('journal summary: the trip forecast rides the card', (t) => {
    function mountSummary(store) {
      const sb = buildSandbox(store);
      vm.runInContext(stripEsm(serviceSrc), sb);
      vm.runInContext(stripEsm(mjsSrc), sb);
      const slot = buildMockSlot();
      sb.window.mountJournalWidget(slot, { mode: 'summary' });
      return slot._innerHTML;
    }
    const seeded = mountSummary({
      td_active_trip_journal: JSON.stringify({
        version: 1, tripName: 'T', activeDay: 'D0',
        days: {
          D0: {
            predictedCondition: 'Clear', predictedMinTemp: '4', predictedMaxTemp: '19',
            actualMinTemp: '6', actualMaxTemp: '17',
          },
        },
      }),
    });
    t.assert(seeded.indexOf('jsc-forecast-line') !== -1 && seeded.indexOf('Clear') !== -1
      && seeded.indexOf('4\u00B0\u202619\u00B0') !== -1,
      'the summary states the day forecast and its range');
    t.assert(/jsc-fc-delta">\u0394 \+2\u00B0C/.test(seeded),
      '…and the delta against it once the day has a reading (got a different number)');

    // An ARCHIVED trip states ITS OWN captured forecast and never asks the live
    // cache: browsing a closed trip must not borrow today's sky (the same
    // session-isolation rule the day pills follow).
    const sbArch = buildSandbox({
      td_active_trip_journal: JSON.stringify({ version: 1, activeDay: 'D0', days: { D0: {} } }),
    });
    vm.runInContext(stripEsm(serviceSrc), sbArch);
    const liveSeedReads = [];
    sbArch.window.JournalService = Object.assign({}, sbArch.window.JournalService, {
      tripWeatherSeed: function () { liveSeedReads.push(1); return { condition: 'Sunny', minTemp: 9, maxTemp: 20 }; },
    });
    vm.runInContext(stripEsm(mjsSrc), sbArch);
    const slotArch = buildMockSlot();
    sbArch.window.mountJournalWidget(slotArch, {
      mode: 'summary',
      trip: { title: 'Closed trip', days: { D0: {} }, weather: { current: { condition: 'Snow', lo: -3, temp: 2 } } },
    });
    t.assert(slotArch._innerHTML.indexOf('Snow') !== -1
      && slotArch._innerHTML.indexOf('-3\u00B0\u20262\u00B0') !== -1,
      'an archived trip states its own captured forecast (got a different sky)');
    t.assert(liveSeedReads.length === 0,
      '…and never reads the live forecast cache for it');

    // A day with no forecast anywhere: no empty shell, and no invented numbers.
    const empty = mountSummary({
      td_active_trip_journal: JSON.stringify({ version: 1, activeDay: 'D0', days: { D0: {} } }),
    });
    t.assert(empty.indexOf('jsc-forecast-line') === -1,
      'nothing forecast and nothing read — the card states no forecast rather than a blank line');
  });

  // Audit 2026-09 J4: the widget resolved its locale from window.currentLang,
  // which nothing in the app writes, so the editor rendered English for every
  // user and I18N_DICT.es was dead. Locale now comes from localStorage
  // .td_locale — the same key js/i18n-bridge.mjs::tdGetLocale reads.
  await tester.group('JournalWidget.mjs: locale resolves from td_locale (audit 2026-09 J4)', (t) => {
    t.assert(/localStorage\.getItem\('td_locale'\)/.test(mjsSrc),
      'the locale helper reads the canonical td_locale key');
    t.assert(!/window\.currentLang\s*\)\s*\{[\s\S]{0,40}lang = window\.currentLang/.test(mjsSrc),
      'currentLang is no longer the primary locale source');

    const storage = { td_locale: 'es' };
    const sb = buildSandbox(storage);
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;

    t.assert(html.indexOf('Diario de Ruta') !== -1 || html.indexOf('Bitácora Activa') !== -1,
      'a Spanish locale renders the Spanish journal chrome');
    t.assert(html.indexOf('Índice Progresivo') !== -1,
      'the progressive TOC label is Spanish');
    t.assert(html.indexOf('Progressive TOC') === -1,
      'no English TOC label leaks through in Spanish');

    // English stays the default with no stored preference.
    const sbEn = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbEn);
    const slotEn = buildMockSlot();
    sbEn.window.mountJournalWidget(slotEn, { mode: 'edit' });
    t.assert(slotEn._innerHTML.indexOf('Progressive TOC') !== -1,
      'no stored locale still renders English');
  });

  // Audit 2026-09 J3: the TOC tick marks used to come from a hand-rolled
  // predicate per entry, so they disagreed with the full panel and the
  // Active-Trip chip for the same day.
  await tester.group('JournalWidget.mjs: TOC completeness comes from the canonical model (audit 2026-09 J3)', (t) => {
    t.assert(/function _tocNavHtml\(/.test(mjsSrc), 'the TOC is built by a dedicated renderer');
    t.assert(/sectionStatusForDay/.test(mjsSrc),
      'the TOC reads JournalService.sectionStatusForDay');
    t.assert(!/_\(ratingVal > 0 \? 'done' : ''\)/.test(mjsSrc),
      'the old per-entry rating predicate is gone');
    t.assert(!/_\(dayData\.actualCondition \? 'done' : ''\)/.test(mjsSrc),
      'the old per-entry weather predicate is gone');
    t.assert(mjsSrc.indexOf('_pitchNavAnchor') === -1,
      'the hand-appended pitch anchor is replaced by the model-driven loop');

    // Every canonical section must be referenced by the TOC metadata map, so
    // adding a section to the model without a TOC entry is caught here.
    const kv = mjsSrc.match(/var TOC_META_BY_KEY = \{([\s\S]*?)\n\};/);
    t.assert(!!kv, 'TOC_META_BY_KEY is declared');
    if (kv) {
      ['moments', 'vibe', 'activity', 'crew', 'links', 'story', 'weather', 'gear', 'hydration', 'pitch']
        .forEach((key) => {
          t.assert(new RegExp(key + ':').test(kv[1]), 'TOC metadata covers the ' + key + ' section');
        });
    }

    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;
    ['toc-moments', 'toc-links'].forEach((id) => {
      t.assert(html.indexOf(id) !== -1, 'the ' + id + ' anchor is still rendered');
    });
    t.assert((html.match(/jw-toc-link/g) || []).length >= 10,
      'all ten section anchors render (no section is lost to the rewrite)');
  });

  // Session isolation (audit 2026-09): the compact summary is rendered from the
  // LIVE journal (td_active_trip_journal). Given an ARCHIVED trip (props.trip —
  // Trip Details from the history surfaces) it must render THAT trip's days and
  // name, keep its day switching view-only, and offer no edit affordance — the
  // full companion already does all three, and the two surfaces have to agree.
  await tester.group('summary card: an archived trip never inherits the live journal', (t) => {
    const liveJournal = JSON.stringify({
      version: 1,
      tripName: 'LIVE trip',
      tripDesc: '',
      tripPhotoUrl: '',
      activeDay: 'D0',
      days: { D0: { notes: 'live notes', distance: 5 }, D1: { notes: 'live day 2' } },
    });

    function mountSummary(props, storage) {
      const sb = buildSandbox(storage);
      vm.runInContext(stripEsm(mjsSrc), sb);
      const chips = [];
      const slot = buildMockSlot();
      slot.querySelectorAll = function (sel) {
        if (sel !== '[data-jsc-day]') return [];
        if (!chips._built) {
          chips._built = true;
          const re = /data-jsc-day="([^"]+)"/g;
          let m;
          while ((m = re.exec(this._innerHTML)) !== null) {
            const key = m[1];
            const btn = {
              getAttribute: (a) => (a === 'data-jsc-day' ? key : null),
              _click: null,
              addEventListener: (type, fn) => { if (type === 'click') btn._click = fn; },
            };
            chips.push(btn);
          }
        }
        return chips;
      };
      sb.window.mountJournalWidget(slot, props);
      return { sb, slot, chips };
    }

    const archivedTrip = {
      name: 'Closed Trip',
      activity: 'hike',
      days: { D1: { notes: 'archived notes', distance: 12 }, D2: { notes: 'archived day 2' } },
    };
    const store = { td_active_trip_journal: liveJournal };
    const a = mountSummary({ mode: 'summary', readOnly: true, trip: archivedTrip }, store);
    t.assert(a.slot._innerHTML.indexOf('Closed Trip') !== -1,
      'the archived summary is titled with the browsed trip, not the live journal');
    t.assert(a.slot._innerHTML.indexOf('live notes') === -1,
      'the live journal\'s notes never leak into the archived preview');
    t.assert(a.slot._innerHTML.indexOf('archived notes') !== -1,
      'the archived day\'s own notes render');
    t.assert(a.slot._innerHTML.indexOf('data-jsc-day="D1"') !== -1
      && a.slot._innerHTML.indexOf('data-jsc-day="D2"') !== -1
      && a.slot._innerHTML.indexOf('data-jsc-day="D0"') === -1,
      'the day chips come from the archived trip\'s days, not the live journal\'s');
    t.assert(a.slot._innerHTML.indexOf('data-jsc-action="edit"') === -1,
      'an archived trip offers no Edit affordance (its data is not the live journal\'s to mutate)');

    t.assert(a.chips.length >= 1 && typeof a.chips[0]._click === 'function',
      'the archived summary wires its day chips');
    a.chips[0]._click();
    const after = JSON.parse(store.td_active_trip_journal);
    t.assert(after.activeDay === 'D0',
      'switching a day on an archived trip does not write the live journal');
    t.assert(after.days.D0.notes === 'live notes', 'the live journal is otherwise untouched');

    // Positive control: the LIVE card still persists the chosen day.
    const liveStore = { td_active_trip_journal: liveJournal };
    const b = mountSummary({ mode: 'summary', readOnly: true }, liveStore);
    t.assert(b.slot._innerHTML.indexOf('data-jsc-action="edit"') !== -1,
      'the live card keeps its Edit affordance');
    const d1 = b.chips.filter((c) => c.getAttribute('data-jsc-day') === 'D1')[0] || b.chips[0];
    d1._click();
    t.assert(JSON.parse(liveStore.td_active_trip_journal).activeDay === 'D1',
      'a live day switch still persists the chosen day');
  });

  // User report 2026-11: the journal opened from the summary audit showed an
  // empty trip name/description over a finished trip that had both. Finishing a
  // trip clears `journal_draft`, so the banner's identity has to come from the
  // archived record the audit hands over — under the archive's own field names,
  // not the journal state's (`tripName` / `tripDesc` / `tripPhotoUrl`).
  await tester.group('journal banner: a finished trip keeps the name it was given', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    // The record the summary audit hands the editor: no saved days (so it used
    // to fall through to the cleared live key) and the identity under the
    // archive's aliases, not the journal state's field names.
    sb.window.mountJournalWidget(slot, {
      mode: 'edit',
      fullPanel: true,
      trip: {
        timestamp: 1,
        missionParams: { name: 'Outing in Ciudad Real' },
        desc: 'Hike - Ciudad Real, ES',
        photoUrl: 'https://images.example/cover.jpg',
      },
    });
    const html = slot._innerHTML;
    t.assert(html.indexOf('trip-name-input') !== -1, 'the banner still renders');
    t.assert(/id="trip-name-input"[^>]*value="Outing in Ciudad Real"/.test(html),
      'the archived record names the trip in the banner (it used to open blank)');
    t.assert(html.indexOf('Hike - Ciudad Real, ES') !== -1,
      'the archived description fills the banner textarea');
    t.assert(html.indexOf('https://images.example/cover.jpg') !== -1,
      'the archived cover photo fills the banner URL field');

    // …and section 9 states the PLAN the record captured, not today's empty
    // bucket: the audit used to say "No meals picked" over a trip the planner
    // had filled (user report 2026-11).
    const sbPlan = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sbPlan);
    const slotPlan = buildMockSlot();
    sbPlan.window.mountJournalWidget(slotPlan, {
      mode: 'edit',
      fullPanel: true,
      trip: {
        timestamp: 2,
        title: 'Outing in Ciudad Real',
        days: { D0: { notes: 'x' } },
        review: {
          hnp: {
            scenario: { humanWater: 1, electrolytes: 4, humanCalories: 1100, protein: 60, foodKg: 0.8, tripDays: 1 },
            meals: [{ name: 'Cold-soak oats', servings: 2, icon: '🥣' }],
          },
        },
      },
    });
    const planHtml = slotPlan._innerHTML;
    t.assert(planHtml.indexOf('data-sec-key="hydration"') !== -1,
      'the Hydration & Nutrition card is on the archived audit journal');
    t.assert(planHtml.indexOf('Cold-soak oats') !== -1,
      'the record\'s own meal picks fill the Meals row (not "No meals picked")');
    t.assert(planHtml.indexOf('No meals picked') === -1,
      'the empty-meals copy is gone once the record carries picks');
    t.assert(/Plan 1 L/.test(planHtml), 'the record\'s water plan is the card\'s plan');
  });

  const ok = tester.report();
  if (!ok) process.exit(1);
}

runTests();
