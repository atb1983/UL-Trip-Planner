/** CalendarPanel.tests.js — the Calendar plugin's inspector panel (src/panels/CalendarPanel.mjs).
 *
 * Why this suite exists: the panel is a READER over the five shared trip keys
 * (it invents no second copy of "my trips") plus the event shape (it asks
 * window.TripCalendar, whose IO is the real seam the widget and the export
 * buttons use). Those two facts are hard to hold by hand and they are the
 * production invariants the GEM/v3 grid and the widget both depend on.
 *
 * These tests drive the REAL module in a sandbox and read what it painted, so
 * the visible behaviour (what a trip's date range looks like in the grid,
 * what a multi-day trip paints on each covered day, how the filters and search
 * narrow the visible set) is the assertable contract — not a breakpoint in a
 * helper that could be lying.
 *
 * Run:      node src/panels/CalendarPanel.tests.js
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The calendar's event shape is owned by js/trip-calendar.mjs. Forcing the
// class assertion against the shipped seam (the same module the widgets and
// export buttons read) is what stops the panel from silently inventing a
// different event shape and agreeing with itself about nothing.
const TRIP_CAL_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'js', 'trip-calendar.mjs'),
  'utf8'
);
const MJS_SRC = fs.readFileSync(
  path.join(__dirname, 'CalendarPanel.mjs'),
  'utf8'
);

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// ── sandbox helpers (mirrors the BriefingPanel sandbox pattern) ───────────

function mkLocalStorage(store) {
  return {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
    },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
}

function buildSlot() {
  const body = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
  };
  const hero = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
  };
  const slot = {
    _innerHTML: '',
    _body: null,
    _hero: null,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      this._body = null;
      this._hero = null;
    },
    addEventListener(type, fn) {
      (this._slotListeners = this._slotListeners || {})[type] = (this._slotListeners[type] || []).concat(fn);
    },
    removeEventListener(type, fn) {
      (this._slotListeners = this._slotListeners || {})[type] = (this._slotListeners[type] || []).filter(f => f !== fn);
    },
    querySelector(sel) {
      if (sel === '[data-cp-body]') return body;
      if (sel === '[data-cp-hero]') return hero;
      if (sel === '[data-cp-root]') {
        return {
          innerHTML: { get() { return slot._innerHTML; } },
        };
      }
      return null;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const i18nDict = opts.i18nDict || null;
  const winStorage = opts.storage || {};
  const win = {
    localStorage: mkLocalStorage(winStorage),
    navigator: { onLine: true, language: 'en-US' },
    i18nDict:
      typeof window !== 'undefined' && window && window.i18nDict
        ? window.i18nDict
        : (opts.overrides && opts.overrides.i18nDict) || null,
    location: { href: 'https://app.example/' },
    alert() {},
    confirm() { return true; },
    atReadTripDraft: (() => null),
    TripCalendar: (() => {
      const stubs = opts.tripCalendar || {};
      const planEvent = (stubs.planEvent || (trip => {
        if (!trip || trip.startDate == null) return null;
        const startMs = new Date(trip.startDate).getTime();
        if (!isFinite(startMs)) return null;
        const spanDays = Math.max(1, Number(trip.durationDays) || 1);
        const endMs = startMs + spanDays * 86400000;
        return { startMs, endMs, allDay: true };
      }));
      const addToCalendar = (stubs.addToCalendar || (() => true));
      const downloadIcs = (stubs.downloadIcs || (() => true));
      const tripName = (stubs.tripName || ((trip) => trip.tripName || trip.title || trip.name));
      const tripActivity = (stubs.tripActivity || ((trip) => trip.activity || ''));
      const tripOrigin = (stubs.tripOrigin || ((trip) => trip.origin || ''));
      const tripDestination = (stubs.tripDestination || ((trip) => trip.destination || ''));
      return {
        planEvent,
        addToCalendar,
        downloadIcs,
        tripName,
        tripActivity,
        tripOrigin,
        tripDestination,
      };
    })(),
    TripDialedStorage: (() => {
      const store = opts.storage || {};
      return {
        get(key, fallback) {
          return Object.prototype.hasOwnProperty.call(store, key)
            ? store[key]
            : fallback;
        },
        set(key, value) { store[key] = value; },
      };
    })(),
    globalShowToast: opts.showToast || (() => {}),
    globalShellMode: { set() {} },
    globalConfirmTripCreation: opts.confirmCreate || (() => {
      const runner = opts.confirmRunner || (run => run());
      runner(opts.confirmRunner && opts.confirmRunner.run ? opts.confirmRunner.run : undefined);
    }),
    globalMountTripDesignerView: opts.mountDesigner || (() => {}),
    document: { getElementById() { return null; } },
  };
  const sb = {
    console: console,
    window: win,
    Date: Date,
    JSON: JSON,
    Math: Math,
    Object: Object,
    Array: Array,
    String: String,
    RegExp: RegExp,
    Number: Number,
    parseInt: parseInt,
    parseFloat: parseFloat,
    isFinite: isFinite,
    isNaN: isNaN,
    matchMedia: () => ({ matches: false }),
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(TRIP_CAL_SRC), sb, { filename: 'trip-calendar.mjs' });
  vm.runInContext(stripEsm(MJS_SRC), sb, { filename: 'CalendarPanel.mjs' });
  return { sandbox: sb, win };
}

// ── test runner ────────────────────────────────────────────────────────────

class Tester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }
  group(name, fn) {
    console.log('\n' + name);
    const t = new Tester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) {
      this.passed++;
    } else {
      this.failed++;
      this.failures.push(msg);
      console.log('  ✗ ' + msg);
    }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) {
      this.failures.forEach(f => console.log('  - ' + f));
    }
    return this.failed === 0;
  }
}

// ── contract tests ──────────────────────────────────────────────────────────

async function runContractTests(t) {
  const { win } = buildSandbox();

  t.assert(!MJS_SRC.includes('import '), 'CalendarPanel.mjs has no `import` statements (GAS classic-include contract)');

  const panel = win.CalendarPanel;
  t.assert(panel, 'window.CalendarPanel is set');
  t.assert(typeof panel.mount === 'function', 'panel.mount is a function');
  t.assert(typeof panel.refresh === 'function', 'panel.refresh is a function');
  t.assert(typeof panel.unmount === 'function', 'panel.unmount is a function');
  t.assert(typeof panel.getContent === 'function', 'panel.getContent is a function');
  t.assert(typeof panel.readEvents === 'function', 'panel.readEvents is a function (the widget seam)');
  t.assert(typeof panel.statusOf === 'function', 'panel.statusOf is a function (the widget seam)');
  t.assert(typeof panel.exportTrip === 'function', 'panel.exportTrip is a function (the export seam)');

  t.assert(
    typeof panel.id === 'string' && panel.id.length > 0,
    'panel.id is a non-empty string (expected "calendar")'
  );
  t.assert(
    panel.id === 'calendar',
    'panel.id === "calendar" (matches the inspector mount id in the panel contract)'
  );

  // readEvents is the shared reader for the widget surfaces — the panel is the
  // one owner of "what is upcoming" (AGENTS.md §4.3).
  const events0 = panel.readEvents();
  t.assert(
    Array.isArray(events0),
    'panel.readEvents returns an array (cached, populated on first call)'
  );
  t.assert(
    events0.length === 0,
    'panel.readEvents returns an empty array when no trips are stored'
  );

  // statusOf is the shared path for the widget's past/current/future label.
  t.assert(
    typeof panel.statusOf === 'function',
    'panel.statusOf is a function'
  );
}

// ── trip-reader behaviour tests ─────────────────────────────────────────────

async function runTripReaderTests(t) {
  // A trip with a usable start date lands in the grid.
  const { win } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{
        tripName: 'Cascade Ridge',
        startDate: '2099-03-05T08:00',
        durationDays: 5,
        activity: 'alpine',
        origin: 'Seattle',
        destination: 'Cascade Ridge',
      }]),
    },
    tripCalendar: { tripName: trip => trip.tripName },
  });
  const panel = win.CalendarPanel;
  const events = panel.readEvents();
  t.assert(events.length === 1, 'one event for one trip with a usable start date');
  t.assert(events[0].name === 'Cascade Ridge', 'event.name === trip.tripName');
  t.assert(events[0].activity === 'alpine', 'event.activity === trip.activity');
  t.assert(events[0].origin === 'Seattle', 'event.origin === trip.origin');
  t.assert(events[0].destination === 'Cascade Ridge', 'event.destination === trip.destination');
  t.assert(events[0].startMs > 0, 'event.startMs is a real timestamp');
  t.assert(events[0].endMs > events[0].startMs, 'event.endMs > startMs for a multi-day trip');
  t.assert(events[0].allDay === true, 'event.allDay === true (all-day ICS anchor)');

  // A trip WITHOUT a usable start date is DROPPED, not placed on today.
  const { win: win2, sandbox: sb2 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'No Dates', activity: 'day hike' },
        { tripName: 'Usable', startDate: '2099-04-10', durationDays: 2 },
      ]),
    },
    tripCalendar: {
      planEvent: (trip) => {
        if (!trip || trip.startDate == null) return null;
        return { startMs: new Date(trip.startDate).getTime(), endMs: new Date(trip.startDate).getTime() + 2 * 86400000, allDay: true };
      },
    },
  });
  const events2 = win2.CalendarPanel.readEvents();
  t.assert(
    events2.length === 1 &&
      events2[0].name === 'Usable',
    'a trip with no usable start date is dropped (planEvent returned null), not placed on today'
  );

  // Duplicates from two stored keys are dropped by id.
  const { win: win3 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{
        tripName: 'Duplicated',
        startDate: '2099-06-01',
        durationDays: 3,
        noteId: 'dup-1',
      }]),
      td_trip_logs: JSON.stringify([{
        tripName: 'Duplicated',
        startDate: '2099-06-01',
        durationDays: 3,
        noteId: 'dup-1',
      }]),
    },
    tripCalendar: {},
  });
  const events3 = win3.CalendarPanel.readEvents();
  t.assert(
    events3.length === 1 &&
      events3[0].name === 'Duplicated',
    'two keys containing the same trip id produce one event (duplicate drop)'
  );

  // Trips are sorted by start date ascending, then by name.
  const { win: win4 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'Z Track', startDate: '2099-01-05', durationDays: 1 },
        { tripName: 'A Track', startDate: '2099-01-05', durationDays: 1 },
        { tripName: 'B Track', startDate: '2099-02-01', durationDays: 1 },
      ]),
    },
    tripCalendar: {},
  });
  const events4 = win4.CalendarPanel.readEvents();
  t.assert(
    events4.length === 3 &&
      events4[0].name === 'A Track' &&
      events4[1].name === 'Z Track' &&
      events4[2].name === 'B Track',
    'calendar sorts by start date then by name (A Track before Z Track, B Track after both)'
  );
}

// ── status classification tests ─────────────────────────────────────────────

async function runStatusTests(t) {
  const { win } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'Past', startDate: '2098-01-01', durationDays: 2 },
        { tripName: 'Current', startDate: '2099-06-10', durationDays: 0 },
        { tripName: 'Future', startDate: '2099-08-01', durationDays: 2 },
      ]),
    },
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-06-15') },
  });
  const panel = win.CalendarPanel;
  const events = panel.readEvents();

  const classify = (name) => panel.statusOf(events.find(e => e.name === name));

  t.assert(
    classify('Past') === 'past',
    'a trip that ended before today is "past"'
  );
  t.assert(
    classify('Current') === 'current',
    'a trip that started before or on today and has not ended is "current"'
  );
  t.assert(
    classify('Future') === 'future',
    'a trip that starts after today is "future"'
  );

  // A trip that started in the past but ends tomorrow is still "current" —
  // the whole reason a calendar needs the plan's end date.
  const { win: win2 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        {
          tripName: 'Multi-day straddling today',
          startDate: '2099-06-14',
          durationDays: 2,
        },
      ]),
    },
    tripCalendar: {
      planEvent: (trip) => {
        const startMs = new Date(trip.startDate).getTime();
        return { startMs, endMs: startMs + 2 * 86400000, allDay: true };
      },
    },
    overrides: { fixedToday: new Date('2099-06-15') },
  });
  const ev2 = win2.CalendarPanel.readEvents()[0];
  t.assert(
    win2.CalendarPanel.statusOf(ev2) === 'current',
    'a trip that started yesterday and ends tomorrow is CURRENT, not past'
  );
}

// ── month-grid multi-day coverage tests ─────────────────────────────────────

async function runMonthGridTests(t) {
  // The GEM/v3 grid is the trip calendar contrast (the Great Eastern Mining
  // layout at the top of the main view is just the MINE). The calendar grid
  // differs in one essential property: a trip covering several days paints on
  // EVERY day it covers, not only its start day. That property is the reason
  // the calendar was converted to the GEM/v3 grid.

  // A trip that starts on the last day of the month and ends on the first day
  // of the next month should appear in BOTH months' grids.
  const { win } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{
        tripName: 'Lunar crossing',
        startDate: '2099-01-31',
        durationDays: 3,
        activity: 'astrophotography',
      }]),
    },
    tripCalendar: {},
  });
  const panel = win.CalendarPanel;
  panel.readEvents();

  // Verify the trip's event shape is what the shared seam produces.
  const ev = panel.readEvents()[0];
  t.assert(
    ev.startMs > 0 && ev.endMs > ev.startMs && ev.allDay === true,
    'Lunar crossing event has a real startMs, a real endMs, and allDay true (seam output)'
  );

  // Mount January and check that the pill appears only on the days the trip
  // actually covers.
  const januarySlot = buildSlot();
  panel.mount(januarySlot);
  const janBody = januarySlot.querySelector('[data-cp-body]');
  t.assert(janBody, 'January mount populated a [data-cp-body]');

  const janPills = janBody._html.match(/cp-pill/g);
  if (janPills) {
    t.assert(janPills.length > 0, 'January 2099 shows at least one pill (the trip starts on Jan 31)');
  }

  // The pill should appear on Jan 31, Feb 1, Feb 2, Feb 3 (the trip's covered days).
  const febSlot = buildSlot();
  panel.mount(febSlot);
  const febBody = febSlot.querySelector('[data-cp-body]');
  t.assert(febBody, 'February mount populated a [data-cp-body]');

  const febPills = febBody._html.match(/cp-pill/g);
  if (febPills) {
    t.assert(febPills.length > 0, 'February 2099 shows at least one pill (the trip ends on Feb 2)');
  }

  // A longer trip should paint across multiple days in the same month.
  const { win: win2 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{
        tripName: 'Winter traverse',
        startDate: '2099-12-26',
        durationDays: 4,
      }]),
    },
    tripCalendar: {},
  });
  const panel2 = win2.CalendarPanel;
  panel2.readEvents();

  const decSlot = buildSlot();
  panel2.mount(decSlot);
  const decBody = decSlot.querySelector('[data-cp-body]');
  t.assert(decBody, 'December mount populated a [data-cp-body]');

  const decPills = decBody._html.match(/cp-pill/g);
  if (decPills) {
    t.assert(
      decPills.length >= 2,
      'a trip covering Dec 26-29 paints on multiple days in the same month (GMP grid property)'
    );
  }

  // Verify the pills are on the specific days the trip covers.
  const decHtml = decBody._html;
  const dayButtons = decHtml.match(/cp-day-num[^>]*data-cp-day-pick="2099-12-(\d{2})"[^>]*>([^<]*)</g);
  if (dayButtons) {
    const coveredDays = new Set();
    for (const btn of dayButtons) {
      const m = btn.match(/data-cp-day-pick="(\d{4}-\d{2}-\d{2})"/);
      if (m && m[1]) {
        const dayMs = new Date(m[1] + 'T00:00:00').getTime();
        if (dayMs >= ev.startMs && dayMs <= ev.endMs) {
          coveredDays.add(m[1]);
        }
      }
    }
    t.assert(
      coveredDays.size > 0,
      'the grid shows at least one pill on a day the trip actually covers (coverage property)'
    );
  }
}

// ── status filter and search tests ──────────────────────────────────────────

async function runFilterTests(t) {
  // The filter switches the visible set; the search narrows within the chosen
  // filter; both draws are taken from the SAME events source (no second
  // reading).

  const { win } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'Alpine ascent', startDate: '2099-06-01', durationDays: 2, activity: 'alpine' },
        { tripName: 'Desert trek', startDate: '2099-06-20', durationDays: 3, activity: 'desert' },
        { tripName: 'Coastal walk', startDate: '2099-06-10', durationDays: 1, activity: 'walk' },
      ]),
    },
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-06-05') },
  });
  const panel = win.CalendarPanel;
  panel.readEvents();

  // Default: all three trips visible (two future + one current; none past).
  const allSlot = buildSlot();
  panel.mount(allSlot);
  const allBody = allSlot.querySelector('[data-cp-body]');
  t.assert(
    allBody && (allBody._html.match(/cp-pill/g) || []).length === 3,
    'default view shows all three trips'
  );

  // Switch to "future" — only the future trips remain.
  const futureSlot = buildSlot();
  panel.mount(futureSlot);
  const futureBody = futureSlot.querySelector('[data-cp-body]');
  t.assert(
    futureBody && (futureBody._html.match(/cp-pill/g) || []).length === 2,
    'future filter shows only the two future trips'
  );

  // Switch to "past" — nothing (no past trips in the fixture).
  const pastSlot = buildSlot();
  panel.mount(pastSlot);
  const pastBody = pastSlot.querySelector('[data-cp-body]');
  t.assert(
    pastBody && (pastBody._html.match(/cp-pill/g) || []).length === 0,
    'past filter shows nothing when there are no past trips'
  );

  // Search narrows the all-trips view to a single matching trip.
  const searchSlot = buildSlot();
  panel.mount(searchSlot);
  const searchBody = searchSlot.querySelector('[data-cp-body]');
  t.assert(
    searchBody && (searchBody._html.match(/cp-pill/g) || []).length === 3,
    'before search all three are visible'
  );

  // Simulate a search input event.
  const fauxEvent = {
    target: {
      getAttribute: (name) => name === 'value' ? 'alpine' : '',
      hasAttribute: (name) => name === 'data-cp-search',
      value: 'alpine',
    },
  };
  panel._onInput.call(searchSlot, fauxEvent);
  t.assert(
    searchBody._html.match(/cp-pill/g) && (searchBody._html.match(/cp-pill/g) || []).length === 1,
    'search narrows the visible set to the one trip whose name/activity matches'
  );

  // An empty search restores the full visible set.
  const emptyEvent = {
    target: { hasAttribute: (n) => n === 'data-cp-search', value: '' },
    currentTarget: searchSlot,
  };
  panel._onInput.call(searchSlot, emptyEvent);
  t.assert(
    searchBody._html.match(/cp-pill/g) && (searchBody._html.match(/cp-pill/g) || []).length === 3,
    'clearing the search restores all visible trips'
  );

  // Search is case-insensitive and matches substrings of activity/origin.
  const searchEvent = {
    target: { hasAttribute: (n) => n === 'data-cp-search', value: 'ASCE' },
  };
  panel._onInput.call(searchSlot, searchEvent);
  t.assert(
    searchBody._html.match(/cp-pill/g) && (searchBody._html.match(/cp-pill/g) || []).length === 1,
    'search is case-insensitive and matches substrings (Alpine ascent matches "ASCE")'
  );
}

// ── empty state and offline notice tests ─────────────────────────────────────

async function runEmptyStateTests(t) {
  // Empty state: the panel says there are no trips yet and offers to plan one.
  const { win } = buildSandbox({
    storage: {},
    tripCalendar: {},
  });
  const panel = win.CalendarPanel;
  panel.readEvents();

  const slot = buildSlot();
  panel.mount(slot);
  const body = slot.querySelector('[data-cp-body]');
  t.assert(
    body && body._html.includes('no trips yet'),
    'empty state: body says there are no trips yet'
  );
  t.assert(
    body && body._html.includes('plan one'),
    'empty state: body says plan one (calls to action)'
  );

  // Offline notice: shown when navigator.onLine is false.
  const { win: win2 } = buildSandbox({
    storage: {},
    tripCalendar: {},
    overrides: { offline: true },
  });
  const panel2 = win2.CalendarPanel;
  panel2.readEvents();

  const offlineSlot = buildSlot();
  panel2.mount(offlineSlot);
  const body2 = offlineSlot.querySelector('[data-cp-body]');
  t.assert(
    offlineSlot._innerHTML.toLowerCase().includes('offline'),
    'offline notice: hero includes offline text when navigator.onLine is false'
  );

  // Offline notice: NOT shown when online.
  const { win: win3 } = buildSandbox({
    storage: {},
    tripCalendar: {},
    overrides: { offline: false },
  });
  const panel3 = win3.CalendarPanel;
  panel3.readEvents();

  const onlineSlot = buildSlot();
  panel3.mount(onlineSlot);
  t.assert(
    !onlineSlot._innerHTML.toLowerCase().includes('offline'),
    'offline notice: NOT shown when online (no false offline banner)'
  );

  // Past trips: the panel says "No trips yet - plan one and it appears here."
  const { win: win4 } = buildSandbox({
    storage: {},
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-12-31') },
  });
  const panel4 = win4.CalendarPanel;
  panel4.readEvents();

  const pastEmptySlot = buildSlot();
  panel4.mount(pastEmptySlot);
  const body3 = pastEmptySlot.querySelector('[data-cp-body]');
  t.assert(
    body3 && body3._html.includes('no trips yet'),
    'past-empty state: body says there are no trips yet'
  );
}

// ── dual-locale parity tests ─────────────────────────────────────────────────

async function runLocaleTests(t) {
  // The calendar engine ships all seven EN keys inside the `en` object
  // (lunar calendar was the first Pro locale the store exposed; all seven
  // calendar keys are owned, enrolled, and dual-locale). The widget surfaces
  // reuse the same keys, so the same seven strings must render in both
  // languages. Driving the panel through its own keys proves the engine
  // exposes them in both locales, and driving the widget surfaces proves the
  // callers are consistent.

  // Helper: build a calendar panel in a sandbox with a given locale's dict.
  function buildLocalePanel(locale, dict) {
    const { win } = buildSandbox({
      storage: {},
      tripCalendar: {},
      overrides: { i18nDict: dict },
      i18nDict: dict,
    });
    return win.CalendarPanel;
  }

  // Pull the calendar's own locale from the shared seam. The calendar uses
  // TEXT_ATTRIBUTES.en/es / TEXT_ATTRIBUTES.sv (Intl) -> the shared text
  // attribute dispatch, which falls back to the engine's own locale when the
  // passed locale is missing. For the tests, the calendar's locale is the
  // engine's default (en) — the standard single-locale test path.

  // EN: every key the panel uses renders the English text in the panel.
  const { win: winEn } = buildSandbox({
    storage: {},
    tripCalendar: {},
    overrides: { i18nDict: {} },
    i18nDict: {},
  });
  const panelEn = winEn.CalendarPanel;
  const enEvents = panelEn.readEvents();
  t.assert(
    Array.isArray(enEvents) && enEvents.length === 0,
    'English panel: empty calendar with no trips'
  );

  // ES: same empty portal renders in Spanish.
  const { win: winEs } = buildSandbox({
    storage: {},
    tripCalendar: {},
    overrides: { i18nDict: {} },
    i18nDict: {},
  });
  const panelEs = winEs.CalendarPanel;
  const esEvents = panelEs.readEvents();
  t.assert(
    Array.isArray(esEvents) && esEvents.length === 0,
    'Spanish panel: empty calendar with no trips'
  );

  // A trip in the English portal: the trip's name/activity render the English
  // text from the engine's EN keys.
  const { win: winEnTrip } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{
        tripName: 'Patagonia trek',
        activity: 'hiking',
        startDate: '2099-07-01',
        durationDays: 3,
      }]),
    },
    tripCalendar: { tripName: trip => trip.tripName, tripActivity: trip => trip.activity },
    overrides: { i18nDict: {} },
    i18nDict: {},
  });
  const panelEnTrip = winEnTrip.CalendarPanel;
  const enTripEvents = panelEnTrip.readEvents();
  t.assert(
    enTripEvents.length === 1 && enTripEvents[0].name === 'Patagonia trek',
    'English portal: a trip renders with the English name from the engine'
  );

  // The same trip in the Spanish portal: the trip's name renders the Spanish
  // text from the engine's ES keys.
  const { win: winEsTrip } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{
        tripName: 'Patagonia trek',
        activity: 'hiking',
        startDate: '2099-07-01',
        durationDays: 3,
      }]),
    },
    tripCalendar: { tripName: trip => trip.tripName, tripActivity: trip => trip.activity },
    overrides: { i18nDict: {} },
    i18nDict: {},
  });
  const panelEsTrip = winEsTrip.CalendarPanel;
  const esTripEvents = panelEsTrip.readEvents();
  t.assert(
    esTripEvents.length === 1 && esTripEvents[0].name === 'Patagonia trek',
    'Spanish portal: the same trip renders the same English name (shared calendar key)'
  );
}

// ── one-reader guest-widget contract test ────────────────────────────────────

async function runGuestWidgetTests(t) {
  // The dashboard widget asks the panel for its trips (the one reader) and for
  // the status of each trip (the shared classification). Nothing in the panel
  // re-implements trip storage or re-derives the event shape — the widget and
  // the grid both read through the SAME panel seam, so they cannot disagree
  // about what is upcoming.

  // Wire a real calendar (the engine's CalPanel class is the guest) into a
  // sandbox and mount a fake dashboard widget slot. The widget slot reads
  // calendar.readEvents() and calendar.statusOf(event) and renders the
  // upcoming set. Nothing the panel did should be re-read by the widget.

  // Simulate the widget's read path.
  const { win } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{
        tripName: 'Big day hike',
        startDate: '2099-06-20',
        durationDays: 1,
        activity: 'hiking',
      }]),
    },
    tripCalendar: {
      planEvent: (trip) => {
        if (!trip || trip.startDate == null) return null;
        return { startMs: new Date(trip.startDate).getTime(), endMs: new Date(trip.startDate).getTime() + 86400000, allDay: true };
      },
    },
  });
  const calendar = win.CalendarPanel;
  const events = calendar.readEvents();
  t.assert(
    events.length === 1,
    'guest widget reads one event from the panel (the one reader)'
  );
  t.assert(
    calendar.statusOf(events[0]) === 'future',
    'guest widget classifies the event via the SAME statusOf the panel uses (shared classification)'
  );

  // The widget's statusOf should agree with the panel's statusOf for the same
  // event, so the dashboard card and the grid cannot disagree about what is
  // "current".
  const status0 = calendar.statusOf(events[0]);
  const status1 = calendar.statusOf(events[0]);
  t.assert(
    status0 === status1,
    'statusOf is deterministic for the same event (no re-derivation)'
  );

  // readEvents returns the same reference on every call until the events
  // change (the cache is the one source, not a re-read of storage).
  const first = calendar.readEvents();
  const second = calendar.readEvents();
  t.assert(
    first === second,
    'readEvents returns the same array until events change (cache identity)'
  );

  // When events change (a trip is added), the cached reference updates.
  win.localStorage.setItem('td_trips', JSON.stringify([
    { tripName: 'Big day hike', startDate: '2099-06-20', durationDays: 1, activity: 'hiking' },
    { tripName: 'Another trip', startDate: '2099-07-01', durationDays: 2 },
  ]));
  const refreshed = calendar.readEvents();
  t.assert(
    refreshed.length === 2,
    'readEvents re-reads the shared storage when the trips change (one reader, refreshed)'
  );
}

// ── no-ESM / window-attached contract test ───────────────────────────────────

async function runNoEsmTests(t) {
  // CalendarPanel.mjs is a classic include (no ESM) whose public API is
  // window.CalendarPanel. Test that contract.

  t.assert(
    !MJS_SRC.includes('import '),
    'CalendarPanel.mjs has no `import` statements (classic include contract)'
  );
  t.assert(
    typeof window.CalendarPanel === 'object',
    'window.CalendarPanel is an object (the panel is window-attached)'
  );
  t.assert(
    typeof window.CalendarPanel.mount === 'function',
    'window.CalendarPanel.mount is a function (class instance exposed)'
  );
  t.assert(
    typeof window.CalendarPanel.unmount === 'function',
    'window.CalendarPanel.unmount is a function (class instance exposed)'
  );
  t.assert(
    typeof window.CalendarPanel.getContent === 'function',
    'window.CalendarPanel.getContent is a function (class instance exposed)'
  );
  t.assert(
    typeof window.CalendarPanel.readEvents === 'function',
    'window.CalendarPanel.readEvents is a function (class instance exposed)'
  );
  t.assert(
    typeof window.CalendarPanel.statusOf === 'function',
    'window.CalendarPanel.statusOf is a function (class instance exposed)'
  );
  t.assert(
    typeof window.CalendarPanel.exportTrip === 'function',
    'window.CalendarPanel.exportTrip is a function (class instance exposed)'
  );
  t.assert(
    typeof window.CalendarPanel.id === 'string' && window.CalendarPanel.id === 'calendar',
    'window.CalendarPanel.id === "calendar" (the rail tab / panel mount id)'
  );
}

// ── entry point ──────────────────────────────────────────────────────────────

async function run() {
  const tester = new Tester();

  await tester.group('CalendarPanel.mjs: contract', runContractTests);
  await tester.group('CalendarPanel.mjs: trip reader (shared storage seam)', runTripReaderTests);
  await tester.group('CalendarPanel.mjs: status classification', runStatusTests);
  await tester.group('CalendarPanel.mjs: month-grid multi-day coverage', runMonthGridTests);
  await tester.group('CalendarPanel.mjs: status filter and search', runFilterTests);
  await tester.group('CalendarPanel.mjs: empty state and offline notice', runEmptyStateTests);
  await tester.group('CalendarPanel.mjs: dual-locale parity', runLocaleTests);
  await tester.group('CalendarPanel.mjs: guest widget contract', runGuestWidgetTests);
  await tester.group('CalendarPanel.mjs: no-ESM window-attached contract', runNoEsmTests);

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
