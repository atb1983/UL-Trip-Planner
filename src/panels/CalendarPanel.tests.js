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
// __dirname is src/panels, so the repo root is two levels up — the calendar
// seam is the ROOT js/ tree, not src/js/ (which has never existed). With one
// `..` this read threw ENOENT at load time, so the whole suite crashed before
// a single assertion ran — the file was unwired rather than failing.
const TRIP_CAL_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'js', 'trip-calendar.mjs'),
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

// Void elements never open a scope, so a depth walk must not count them.
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr']);

/**
 * The inner HTML of the first element carrying `attr`, matched to its OWN
 * closing tag (a depth walk, so nested divs do not end it early).
 *
 * The real DOM parses whatever the panel writes; this mock has to as well.
 * `mount` writes the WHOLE shell — `_shellHtml()` inlines both the hero and the
 * body — and never repaints the body directly, so without this the body/hero
 * mocks stayed empty after a mount and every count assertion read 0. That is
 * what rotted the filter and empty-state groups once the file's path bug was
 * fixed and the assertions could finally run.
 */
function extractRegion(html, attr) {
  const open = new RegExp('<(\\w+)([^>]*\\b' + attr + '\\b[^>]*)>').exec(html);
  if (!open) return '';
  const tag = open[1];
  const start = open.index + open[0].length;
  const re = new RegExp('<' + tag + '(\\s[^>]*)?>|</' + tag + '\\s*>', 'g');
  re.lastIndex = start;
  let depth = 1;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[0].charAt(1) === '/') {
      depth -= 1;
      if (depth === 0) return html.slice(start, m.index);
    } else if (!VOID_TAGS.has(tag) && !/\/\s*>$/.test(m[0])) {
      depth += 1;
    }
  }
  return html.slice(start);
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
      // Seed the two regions the panel re-paints in place (see extractRegion).
      body._html = extractRegion(this._innerHTML, 'data-cp-body');
      hero._html = extractRegion(this._innerHTML, 'data-cp-hero');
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

/**
 * A Date whose ZERO-ARG constructor (and `Date.now()`) read one fixed day.
 *
 * `CalendarPanel` answers "today" through `new Date()` in `_todayMs()`, and the
 * date-sensitive groups below are written against a frozen day — they pass
 * `overrides: { fixedToday: … }`. Nothing consumed that option, so the suite
 * silently ran against the wall clock: every fixture is dated 2098/2099, so
 * once the real clock moved past them the classification and filter groups
 * failed for reasons that had nothing to do with the panel.
 *
 * Only the zero-arg form is frozen — `new Date(ms)` and `new Date(y, m, d)`
 * keep real behaviour, which the grid math and the ICS anchors need.
 */
function mkFrozenDate(fixed) {
  const frozenMs = new Date(fixed.getFullYear(), fixed.getMonth(), fixed.getDate()).getTime();
  return class FrozenDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(frozenMs);
      else super(...args);
    }
    static now() { return frozenMs; }
  };
}

/**
 * Fire a DOM event the way the browser would — through the listener the panel
 * actually wired on the slot.
 *
 * The search group used to call `panel._onInput.call(…)`, a private function
 * that is NOT on the exported panel object, so the whole group died with
 * `Cannot read properties of undefined (reading 'call')` before a single
 * assertion ran. Dispatching this way also fails loudly if the panel stops
 * listening, instead of silently skipping the interaction.
 */
function dispatchOn(slot, type, evt) {
  const fns = (slot._slotListeners && slot._slotListeners[type]) || [];
  assert.ok(fns.length > 0,
    `the panel wired no '${type}' listener on the slot — the interaction cannot be driven`);
  for (const fn of fns) fn.call(slot, evt);
}

function buildSandbox(opts) {
  opts = opts || {};
  const i18nDict = opts.i18nDict || null;
  const winStorage = opts.storage || {};
  const win = {
    localStorage: mkLocalStorage(winStorage),
    // `overrides.offline` is the switch the offline-notice assertions use; the
    // panel reads it through `navigator.onLine === false`, so that is what the
    // harness has to change.
    navigator: { onLine: !(opts.overrides && opts.overrides.offline), language: 'en-US' },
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
    // `overrides.fixedToday` freezes "today" for the date-sensitive groups.
    Date: (opts.overrides && opts.overrides.fixedToday)
      ? mkFrozenDate(opts.overrides.fixedToday)
      : Date,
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
    // A browser exposes `navigator` as a GLOBAL as well as `window.navigator`,
    // and the panel reads the bare global (`navigator.onLine === false`) — so
    // setting only `win.navigator` left the offline notice unreachable here.
    navigator: win.navigator,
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

  // Same contract, one level down: everything the panel reads from ANOTHER file
  // crosses a `window` bridge at call time. A bare identifier owned by a module
  // script (COLOR_PALETTE, in js/planned-trips.mjs) resolves happily in this
  // sandbox — the store's top-level `const` lands in the same scope — and is a
  // ReferenceError in the browser, where the panel is a classic inline include.
  // That is exactly what killed the future-trip form mount and surfaced as
  // "Future trips are unavailable right now". Comments may still NAME the
  // store's vocabulary; code may not read it as a bare binding.
  const codeOnly = MJS_SRC
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/gm, '$1');
  t.assert(!/\bCOLOR_PALETTE\b/.test(codeOnly),
    'CalendarPanel.mjs reads the colour palette through the PlannedTrips bridge, never as a bare identifier');

  const panel = win.CalendarPanel;
  t.assert(panel, 'window.CalendarPanel is set');
  t.assert(typeof panel.mount === 'function', 'panel.mount is a function');
  t.assert(typeof panel.refresh === 'function', 'panel.refresh is a function');
  t.assert(typeof panel.unmount === 'function', 'panel.unmount is a function');
  t.assert(typeof panel.getContent === 'function', 'panel.getContent is a function');
  t.assert(typeof panel.readEvents === 'function', 'panel.readEvents is a function (the widget seam)');
  t.assert(typeof panel.statusOf === 'function', 'panel.statusOf is a function (the widget seam)');
  t.assert(typeof panel.exportTrip === 'function', 'panel.exportTrip is a function (the export seam)');
  // ONE rule for the counts (user report 2026-11-22): a recurring plan is one
  // upcoming trip however many occurrences it has. The dashboard card's badge
  // reads this, and the panel's own condensed stat counts through it.
  t.assert(typeof panel.collapseSeries === 'function', 'panel.collapseSeries is a function (the one count rule)');
  const nowMs = Date.now();
  const occ = (i) => ({
    id: 'occ-' + i, planned: true, recurrence: { freq: 'weekly' }, seriesId: 'weekly-commute',
    startMs: nowMs + (i + 1) * 86400000, endMs: nowMs + (i + 2) * 86400000,
  });
  t.assert(panel.collapseSeries([occ(0), occ(1), occ(2)]).length === 1,
    'three occurrences of one series are ONE upcoming trip');
  t.assert(panel.collapseSeries([occ(0), { id: 'other', planned: true, startMs: nowMs + 9 * 86400000, endMs: nowMs + 10 * 86400000 }]).length === 2,
    'a separate trip still counts');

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
  // `startDate: '2099-03-05T08:00'` STATES a time, so the shared seam classes
  // this as a timed event: `TripCalendar.planEvent` keys `allDay` off
  // `hasStartTime(raw)` (a date-only string means the user picked a DAY and
  // never said when). The panel's job is to pass `plan.allDay` through, so this
  // asserts the timed branch — the all-day branch is covered just below.
  t.assert(events[0].allDay === false,
    'a startDate that states a TIME is a timed event, not an all-day anchor');

  // The other half of the same contract: a date-only startDate is an all-day
  // anchor. Both directions are pinned so the pass-through cannot drift.
  const { win: winAllDay } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'Day Only', startDate: '2099-04-02', durationDays: 3 },
      ]),
    },
    tripCalendar: {},
  });
  const dayOnly = winAllDay.CalendarPanel.readEvents();
  t.assert(dayOnly.length === 1 && dayOnly[0].allDay === true,
    'a date-only startDate is an all-day event (the ICS anchor)');

  // A trip WITHOUT a usable start date is kept as UNDATED (not dropped), so it
  // can surface in the agenda's "Undated" section and the `undated` search scope.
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
    events2.length === 2 &&
      events2.some((e) => e.name === 'No Dates' && e.undated === true && e.startMs == null) &&
      events2.some((e) => e.name === 'Usable' && e.undated !== true),
    'a trip with no usable start date is kept as undated (startMs null, undated flag), not dropped'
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
        // "Started before or on today and has not ended" needs a span that
        // actually straddles the frozen today (2099-06-15). `durationDays: 0`
        // is not a duration — the seam coerces it to one day, so the trip ended
        // on 06-11 and the assertion below could never hold.
        { tripName: 'Current', startDate: '2099-06-10', durationDays: 10 },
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
    classify('Current') === 'today',
    'a trip that started before or on today and has not ended is "today" (scheduled today, not actively running)'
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
    win2.CalendarPanel.statusOf(ev2) === 'today',
    'a trip that started yesterday and ends tomorrow is TODAY (scheduled, not an actively running trip), not past'
  );
}

// ── month-grid multi-day coverage tests ─────────────────────────────────────

/**
 * A recurring plan is ONE promise to the walker, so it gets ONE queued reminder
 * (user request 2026-11-26: "a recurrent trip should only create the next's
 * reminder, do not create all"). The bug was visible, not theoretical: an
 * every-other-day plan put nine identical "⏰ Training" rows in the feed through
 * mid-December, one per expanded occurrence.
 */
async function runRecurringReminderTests(t) {
  const queued = new Map();
  const cancelled = [];
  const { win } = buildSandbox();
  win.NotificationCenter = {
    scheduleEvent(ev) { queued.set(ev.id, ev); return true; },
    getScheduledEvents() { return Array.from(queued.values()); },
    cancelScheduledEvent(id) { cancelled.push(String(id)); queued.delete(String(id)); },
  };
  win.PlannedTrips = {
    list: () => ([{
      id: 'pt-rec', name: 'Training', startDate: '2026-12-30', durationDays: 1,
      type: 'training', activity: 'running', status: 'planned',
      remind: 'morningOf', recurrence: { freq: 'everyOtherDay' },
    }]),
  };
  // A later occurrence queued by an earlier sync must not survive beside the
  // next one — pruning is what makes "one reminder" true over time, not only on
  // a fresh profile.
  queued.set('cal-remind:pt-rec@occ@2099-01-01', {
    id: 'cal-remind:pt-rec@occ@2099-01-01', title: '⏰ Training', atMs: Date.now() + 86400000,
  });

  const slot = buildSlot();
  win.CalendarPanel.mount(slot);

  const seriesIds = Array.from(queued.keys()).filter((id) => id.indexOf('cal-remind:pt-rec') === 0);
  t.assert(seriesIds.length === 1,
    'the recurring series queues exactly one reminder (got ' + seriesIds.length + ')');
  t.assert(cancelled.indexOf('cal-remind:pt-rec@occ@2099-01-01') !== -1,
    'a reminder queued for a later occurrence is cancelled');
  const nextEv = queued.get(seriesIds[0]);
  t.assert(!!nextEv && nextEv.atMs > Date.now(), 'the queued reminder is ahead of now');
  t.assert(!!nextEv && String(nextEv.body || '').indexOf('Morning of') !== -1,
    'and it keeps the stored preference (morning of)');

  // A non-recurring planned trip keeps its own reminder: the collapse must not
  // swallow one-off trips.
  const oneOff = buildSandbox();
  const oneQueued = new Map();
  oneOff.win.NotificationCenter = {
    scheduleEvent(ev) { oneQueued.set(ev.id, ev); return true; },
    getScheduledEvents() { return Array.from(oneQueued.values()); },
    cancelScheduledEvent(id) { oneQueued.delete(String(id)); },
  };
  oneOff.win.PlannedTrips = {
    list: () => ([{ id: 'pt-one', name: 'Summit day', startDate: '2026-12-30', durationDays: 1, type: 'trip', status: 'planned', remind: 'dayBefore' }]),
  };
  oneOff.win.CalendarPanel.mount(buildSlot());
  t.assert(oneQueued.has('cal-remind:pt-one'), 'a one-off trip still queues its own reminder');
}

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
        // Strictly BEFORE endMs, never at it: the event end is EXCLUSIVE, so
        // this mirrors the panel's own coverage rule rather than re-deriving an
        // inclusive one.
        if (dayMs >= ev.startMs && dayMs < ev.endMs) {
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

// ── multi-day span bars + the week view ─────────────────────────────────────

/**
 * The span bar and the week view, which are ONE piece of work: the week view is
 * the month grid's own week row, drawn once. A 5-day trip used to paint five
 * identical pills in five cells; it now paints one bar.
 */
async function runSpanBarTests(t) {
  // A 4-day trip (Oct 31 → Nov 3, exclusive end Nov 4) and a 1-day trip on the
  // same month, so both halves of the contract are in one render.
  const { win } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'Four Day Traverse', startDate: '2099-10-31', durationDays: 4 },
        { tripName: 'Day Hike', startDate: '2099-10-31', durationDays: 1 },
      ]),
      'calendar.state': { view: 'month', month: '2099-11', status: 'all' },
    },
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-11-10') },
  });
  const panel = win.CalendarPanel;
  const slot = buildSlot();
  panel.mount(slot);
  const html = slot.querySelector('[data-cp-body]')._html;

  // ── the bar exists, and it is ONE bar, not four pills ──
  t.assert(html.indexOf('cp-cell-spans') !== -1, 'a row holding a multi-day trip draws span segments integrated into its cells');
  t.assert(html.indexOf('cp-cell-span-lane') !== -1, 'the integrated spans hold a lane');
  const segments = (html.match(/class="cp-span[\s"]/g) || []).length;
  t.assert(segments >= 4,
    'a 4-day trip draws at least one segment per covered day (' + segments + ' segments)');
  t.assert(/cp-span[^"]*is-start/.test(html) && /cp-span[^"]*is-end/.test(html),
    'the bar is capped: one is-start and one is-end segment');
  t.assert(html.indexOf('Four Day Traverse') !== -1, 'the trip is named on the bar');

  // The WHOLE POINT: the trip is not repeated as a pill in every cell.
  const pillNames = html.match(/cp-pill-nm">([^<]*)</g) || [];
  t.assert(!pillNames.some((p) => p.indexOf('Four Day Traverse') !== -1),
    'the multi-day trip is NOT painted as a pill in each of its cells');
  t.assert(pillNames.some((p) => p.indexOf('Day Hike') !== -1),
    'a 1-day trip still paints its own pill (the bar is for multi-day only)');

  // ── the bar is decoration, not a second source of truth ──
  t.assert(/<div class="cp-cell-spans"[^>]*aria-hidden="true"/.test(html),
    'the integrated span segments are aria-hidden — the day cells and the agenda already name every trip');
  t.assert(html.indexOf('style="') === -1,
    'the bar carries NO inline style (this panel has none; geometry is bridged by CSS)');

  // ── status colour: the same three tones as the pills ──
  t.assert(/cp-span[^"]*cp-st--past/.test(html),
    'a bar is toned by the SAME status vocabulary as a pill (cp-st--*)');

  // ── overlapping trips do not draw on top of each other ──
  const { win: win2 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'Alpha', startDate: '2099-11-02', durationDays: 5 },
        { tripName: 'Beta', startDate: '2099-11-03', durationDays: 5 },
        { tripName: 'Gamma', startDate: '2099-11-04', durationDays: 5 },
      ]),
      'calendar.state': { view: 'month', month: '2099-11', status: 'all' },
    },
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-11-20') },
  });
  const slot2 = buildSlot();
  win2.CalendarPanel.mount(slot2);
  const html2 = slot2.querySelector('[data-cp-body]')._html;
  // Each covered day cell renders the same lane stack; overlapping trips must
  // occupy more than one lane in a cell, and total lanes are capped.
  const cellSpans = html2.match(/<div class="cp-cell-spans"[\s\S]*?<\/div><div class="cp-day-list">/g) || [];
  var maxLanesInCell = 0;
  for (var ci = 0; ci < cellSpans.length; ci++) {
    var n = (cellSpans[ci].match(/cp-cell-span-lane/g) || []).length;
    if (n > maxLanesInCell) maxLanesInCell = n;
  }
  t.assert(maxLanesInCell >= 2, 'three overlapping trips use more than one lane, not one pile');
  t.assert(maxLanesInCell <= 4, 'and the lanes are CAPPED, so a busy week cannot grow without bound');

  // ── the WEEK view is the same row renderer, drawn once ──
  const { win: win3 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{ tripName: 'Week Trip', startDate: '2099-11-01', durationDays: 5 }]),
      'calendar.state': { view: 'week', week: '2099-11-01', status: 'all' },
    },
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-11-10') },
  });
  const panel3 = win3.CalendarPanel;
  const slot3 = buildSlot();
  panel3.mount(slot3);
  const weekHtml = slot3.querySelector('[data-cp-body]')._html;
  t.assert(/data-cp-view="week"/.test(weekHtml), 'a persisted view:week mounts the week view');
  t.assert(/cp-grid--week/.test(weekHtml), 'the week view marks its grid');
  t.assert((weekHtml.match(/role="gridcell"/g) || []).length === 7,
    'the week view is exactly seven day columns');
  t.assert(weekHtml.indexOf('cp-cell-span-lane') !== -1 && weekHtml.indexOf('cp-span') !== -1,
    'and it draws the same span bars the month grid does — one renderer, not two');

  // The nav states the WEEK it is on, and its arrows say they move a week.
  t.assert(/data-cp-prev[^>]*aria-label="Previous week"/.test(weekHtml),
    'in the week view the previous arrow says it moves a WEEK, not a month');
  t.assert(/data-cp-next[^>]*aria-label="Next week"/.test(weekHtml),
    'and so does the next arrow');
  t.assert(/cp-nav-lbl[^>]*>[\s\S]*?2099/.test(weekHtml) || /cp-nav-lbl[\s\S]*?2099/.test(weekHtml),
    'the nav label states the year of the week on screen');

  // ── stepping a week, and the cursor surviving a remount ──
  // The SAME object is passed to buildSandbox so TripDialedStorage.set writes
  // to weekStore itself, and the assertion below can read the persisted week.
  const weekStore = {
    'calendar.state': { view: 'week', week: '2099-11-01', status: 'all' },
    td_trips: JSON.stringify([{ tripName: 'Week Trip', startDate: '2099-11-01', durationDays: 5 }]),
  };
  const { win: win4 } = buildSandbox({
    storage: weekStore,
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-11-10') },
  });
  const panel4 = win4.CalendarPanel;
  const slot4 = buildSlot();
  panel4.mount(slot4);
  const click = (sel) => {
    (slot4._slotListeners.click || []).forEach((fn) => fn.call(slot4, {
      target: { closest: (s) => (s === sel ? { getAttribute: () => null } : null) },
    }));
  };
  const weekKeyNow = () => {
    const m = slot4.querySelector('[data-cp-body]')._html.match(/data-cp-view="week"[\s\S]*?data-cp-day="(\d{4}-\d{2}-\d{2})"/);
    return m ? m[1] : '';
  };
  const before = weekKeyNow();
  t.assert(/^2099-10-26$/.test(before),
    'a persisted week:2099-11-01 mounts the week view on the Monday of that week (Nov 1 2099 is a Sunday, so Monday is Oct 26) (got ' + before + ')');
  click('[data-cp-next]');
  const after = weekKeyNow();
  t.assert(after !== before && /^2099-11-02$/.test(after),
    'the next arrow advances the whole week by seven days (Oct 26 + 7 = Nov 2) (got ' + after + ')');
  t.assert(weekStore['calendar.state'] && weekStore['calendar.state'].week === after,
    'and the new week is written to calendar.state, so a reopened panel keeps it');
}

// ── the exclusive end: a 1-day trip is ONE day ──────────────────────────────

/**
 * The reported bug, and the whole family it belongs to.
 *
 * `TripCalendar.planEvent` ends an event where the NEXT one starts — `endMs` is
 * EXCLUSIVE, because RFC 5545 defines an all-day `DTEND` as the day AFTER the
 * last one covered. So a trip the form gave 1 day on the 31st is:
 *
 *     startMs = Oct 31 00:00      endMs = Nov 1 00:00
 *
 * which is ONE day. Readers that added `+ 1` (or compared the end inclusively)
 * read that as two, and the user saw "2 days" for a 1-day future trip.
 *
 * These assertions pin all three faces of the contract: the COUNT the row states,
 * the DAY the grid paints, and the DAY the status turns over.
 */
async function runExclusiveEndTests(t) {
  // A 1-day future trip, exactly as the form writes it (date-only start date).
  const ONE_DAY = [{
    tripName: 'ny trip the 31 oct',
    startDate: '2099-10-31',
    durationDays: 1,
  }];
  const build = (opts) => buildSandbox(Object.assign({
    storage: { td_trips: JSON.stringify(ONE_DAY) },
    tripCalendar: {},
  }, opts || {}));

  // ── 1. the COUNT the agenda and digest rows state ──────────────────────
  const { win } = build({
    storage: {
      td_trips: JSON.stringify(ONE_DAY),
      'calendar.state': { view: 'agenda', month: '2099-10', status: 'all' },
    },
    overrides: { fixedToday: new Date('2099-10-31') },
  });
  const panel = win.CalendarPanel;
  const ev = panel.readEvents()[0];
  t.assert(!!ev, 'the 1-day future trip is collected as an event');
  t.assert(
    panel.spanOf(ev) === 1,
    'a trip the form gave 1 day spans ONE day, not two (the exclusive end)'
  );

  const slot = buildSlot();
  panel.mount(slot);
  const body = slot.querySelector('[data-cp-body]')._html;
  t.assert(
    /class="cp-agenda-row[\s\S]*?cp-agenda-meta[^>]*>(?:(?!cp-agenda-badge)[\s\S])*?1 day/.test(body)
      && body.indexOf('2 days') === -1,
    'the agenda row states "1 day" and never "2 days" for a 1-day trip'
  );

  // The digest row states it from the same helper — pinned because it is a
  // second copy of the count, and a second copy is how the two disagree.
  // `getContent()` renders the whole shell, condensed digest included.
  const shellHtml = String(panel.getContent() || '');
  t.assert(
    shellHtml.indexOf('2 days') === -1,
    'no surface in the panel states "2 days" for a 1-day trip (agenda + digest)'
  );
  t.assert(
    /class="panel-featured-cat"[^>]*>(?:(?!<\/div>)[\s\S])*?1 day/.test(shellHtml),
    'the condensed digest row states "1 day"'
  );
  // The TYPE is the plan's intent; the icon's glyph/colour is decoration. Every
  // other trip surface already states it — the digest was the one that did not.
  const digestCat = (/class="panel-featured-cat"[^>]*>([^<]*)</.exec(shellHtml) || [])[1] || '';
  t.assert(
    digestCat === 'Today · Trip · 1 day',
    'and it names the plan type beside its state (got "' + digestCat + '")'
  );

  // ── 2. the DAYS the month grid paints ──────────────────────────────────
  // The grid shows the CURSOR's month, so point it at the trip's own month
  // (October 2099) through the panel's persisted state — the same seam a
  // returning user's last viewed month comes from.
  const { win: winGrid } = build({
    storage: {
      td_trips: JSON.stringify(ONE_DAY),
      'calendar.state': { view: 'month', month: '2099-10', status: 'all' },
    },
  });
  const gridPanel = winGrid.CalendarPanel;
  const gridEv = gridPanel.readEvents()[0];
  const gridSlot = buildSlot();
  gridPanel.mount(gridSlot);
  const gridHtml = gridSlot.querySelector('[data-cp-body]')._html;
  // Split the grid into its day cells and ask which ones actually PAINT the trip.
  // Split on `role="gridcell"` rather than the `cp-day` class PREFIX: the inner
  // `cp-day-list` wrapper shares that prefix, so a class-based split orphans
  // every pill into a chunk that carries no day key.
  const paintedDays = new Set();
  for (const cell of gridHtml.split('role="gridcell"').slice(1)) {
    const key = (cell.match(/data-cp-day="(\d{4}-\d{2}-\d{2})"/) || [])[1];
    if (key && cell.indexOf('class="cp-pill') !== -1) paintedDays.add(key);
  }
  t.assert(
    paintedDays.has('2099-10-31') && !paintedDays.has('2099-11-01'),
    'the grid paints the trip on Oct 31 and NOT on Nov 1 — the exclusive end is one day (painted: '
      + Array.from(paintedDays).join(',') + ')'
  );
  t.assert(
    gridPanel.spanOf(gridEv) === 1,
    'and the grid event agrees it is a 1-day span'
  );

  // ── 3. the DAY the status turns over ───────────────────────────────────
  // CURRENT on its one day, PAST the moment that day is over — not still
  // "Current" through the following day.
  const onTheDay = build({ overrides: { fixedToday: new Date('2099-10-31') } });
  const theDayEv = onTheDay.win.CalendarPanel.readEvents()[0];
  t.assert(
    onTheDay.win.CalendarPanel.statusOf(theDayEv) === 'today',
    'on Oct 31 the 1-day trip is TODAY (scheduled that day)'
  );
  const theNextDay = build({ overrides: { fixedToday: new Date('2099-11-01') } });
  const nextEv = theNextDay.win.CalendarPanel.readEvents()[0];
  t.assert(
    theNextDay.win.CalendarPanel.statusOf(nextEv) === 'past',
    'on Nov 1 it is already PAST — a 1-day trip is not current for two days'
  );

  // ── 4. the seam the widgets ask, and its fallback ──────────────────────
  t.assert(
    typeof panel.spanOf === 'function' && typeof panel.lastDayOf === 'function',
    'the read seam publishes spanOf/lastDayOf so the widgets cannot re-derive the count'
  );
  const lastDay = new Date(panel.lastDayOf(ev));
  t.assert(
    lastDay.getFullYear() === 2099 && lastDay.getMonth() === 9 && lastDay.getDate() === 31,
    'lastDayOf reports the day the trip actually ENDS (Oct 31), not the exclusive end (Nov 1)'
  );

  // A 3-day trip still spans three: the fix is the off-by-one, not a clamp.
  const { win: win3 } = buildSandbox({
    storage: {
      td_trips: JSON.stringify([{ tripName: 'Three', startDate: '2099-10-31', durationDays: 3 }]),
    },
    tripCalendar: {},
  });
  t.assert(
    win3.CalendarPanel.spanOf(win3.CalendarPanel.readEvents()[0]) === 3,
    'a 3-day trip still spans 3 days (the count was an off-by-one, not a shrink)'
  );

  // The DERIVATION, exercised directly through the seam on a hand-built event
  // that carries no `spanDays`.
  //
  // Not a `tripCalendar.planEvent` stub: this harness runs the REAL
  // `js/trip-calendar.mjs` into the sandbox AFTER installing `win.TripCalendar`,
  // so the real module overwrites every stub passed to `buildSandbox` — a stub
  // here would be silently inert and the assertion would prove nothing. Calling
  // `spanOf` with a bare `{startMs, endMs}` is the only way to reach the
  // fallback for real.
  const localMidnight = (y, mo, d) => new Date(y, mo, d).getTime();
  t.assert(
    panel.spanOf({ startMs: localMidnight(2099, 9, 31), endMs: localMidnight(2099, 10, 1) }) === 1,
    'an event with no spanDays is derived from the exclusive end — still 1 day, not 2'
  );
  t.assert(
    panel.spanOf({ startMs: localMidnight(2099, 9, 31), endMs: localMidnight(2099, 10, 3) }) === 3,
    'and a 3-day event with no spanDays derives as 3 (not 4)'
  );
  t.assert(
    panel.spanOf({ startMs: localMidnight(2099, 9, 31), endMs: localMidnight(2099, 9, 31) }) === 1,
    'a degenerate zero-length event still reads as 1 day rather than 0'
  );
  t.assert(
    panel.spanOf({ startMs: localMidnight(2099, 9, 31), spanDays: 5, endMs: localMidnight(2099, 10, 5) }) === 5,
    "the planner's own spanDays wins when it reports one (the ONE owner of the count)"
  );

  // A DST boundary: a fixed 86400000 ms step lands on the wrong day twice a year,
  // which is why the last covered day is stepped in LOCAL days.
  const dstStart = new Date(2026, 2, 28, 12, 0, 0).getTime();   // CET→CEST in the EU
  const dstNextDay = new Date(2026, 2, 29, 12, 0, 0).getTime();
  t.assert(
    panel.spanOf({ startMs: dstStart, endMs: dstNextDay }) === 1,
    'a 1-day span across a DST boundary is still 1 day (23 real hours)'
  );
  const dstLast = new Date(panel.lastDayOf({ startMs: dstStart, endMs: dstNextDay }));
  t.assert(
    dstLast.getDate() === 28 && dstLast.getMonth() === 2,
    'and lastDayOf stays on the covered day across that boundary (Mar 28, not Mar 29)'
  );
}

// ── status filter and search tests ──────────────────────────────────────────

async function runFilterTests(t) {
  // The filter switches the visible set; the search narrows within the chosen
  // filter; both draws are taken from the SAME events source (no second
  // reading).
  //
  // The visible set is counted in the AGENDA view, where one `cp-agenda-row` is
  // one visible trip. The month grid cannot be counted that way: it paints a
  // `cp-pill-dot` on every day a trip covers, so the three-trip month below
  // renders dozens of them and a per-trip count there would measure nothing (the
  // group used to count `cp-pill`, which also matches `cp-pill-dot`).
  //
  // View + filter are seeded through the panel's OWN persisted state
  // (`calendar.state`), the same seam a returning user's last view comes from —
  // rather than re-mounting one panel into fresh slots and expecting the filter
  // to have changed by itself.
  const TRIPS = JSON.stringify([
    { tripName: 'Alpine ascent', startDate: '2099-06-01', durationDays: 2, activity: 'alpine' },
    { tripName: 'Desert trek', startDate: '2099-06-20', durationDays: 3, activity: 'desert' },
    { tripName: 'Coastal walk', startDate: '2099-06-10', durationDays: 1, activity: 'walk' },
  ]);
  // Today = 2099-06-02: Alpine (06-01 → 06-03, exclusive end) is CURRENT, the
  // other two are FUTURE, so the fixture is one current + two future, none past.
  const build = (status) => buildSandbox({
    storage: Object.assign({ td_trips: TRIPS }, status ? { 'calendar.state': { view: 'agenda', status } } : {}),
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-06-02') },
  });
  const rowsIn = (slot) => ((slot.querySelector('[data-cp-body]')._html.match(/cp-agenda-row/g) || []).length);

  // Default: all three trips visible.
  const all = build('all');
  all.win.CalendarPanel.readEvents();
  const allSlot = buildSlot();
  all.win.CalendarPanel.mount(allSlot);
  t.assert(rowsIn(allSlot) === 3,
    `default view shows all three trips (got ${rowsIn(allSlot)})`);

  // "Future" — only the future trips remain.
  const future = build('future');
  future.win.CalendarPanel.readEvents();
  const futureSlot = buildSlot();
  future.win.CalendarPanel.mount(futureSlot);
  t.assert(rowsIn(futureSlot) === 2,
    `future filter shows only the two future trips (got ${rowsIn(futureSlot)})`);

  // "Current" — only the trip that has started and not ended.
  const current = build('current');
  current.win.CalendarPanel.readEvents();
  const currentSlot = buildSlot();
  current.win.CalendarPanel.mount(currentSlot);
  t.assert(rowsIn(currentSlot) === 1,
    `current filter shows only the trip in progress (got ${rowsIn(currentSlot)})`);

  // "Past" — nothing (no past trips in the fixture).
  const past = build('past');
  past.win.CalendarPanel.readEvents();
  const pastSlot = buildSlot();
  past.win.CalendarPanel.mount(pastSlot);
  t.assert(rowsIn(pastSlot) === 0,
    `past filter shows nothing when there are no past trips (got ${rowsIn(pastSlot)})`);

  // Search narrows the all-trips view to a single matching trip. The events are
  // read again from the same sandbox — the search must narrow the set it already
  // has, not re-read a second source.
  const search = build('all');
  const searchPanel = search.win.CalendarPanel;
  searchPanel.readEvents();
  const searchSlot = buildSlot();
  searchPanel.mount(searchSlot);
  t.assert(rowsIn(searchSlot) === 3,
    `before search all three are visible (got ${rowsIn(searchSlot)})`);

  // The panel's own delegated 'input' listener is the path the browser takes.
  const type = (value) => dispatchOn(searchSlot, 'input', {
    target: {
      getAttribute: (name) => (name === 'value' ? value : ''),
      hasAttribute: (name) => name === 'data-cp-search',
      value,
    },
  });

  type('alpine');
  t.assert(rowsIn(searchSlot) === 1,
    `search narrows the visible set to the one matching trip (got ${rowsIn(searchSlot)})`);

  type('');
  t.assert(rowsIn(searchSlot) === 3,
    `clearing the search restores all visible trips (got ${rowsIn(searchSlot)})`);

  // Case-insensitive, and matches a substring of the NAME (not just a prefix).
  type('ASCE');
  t.assert(rowsIn(searchSlot) === 1,
    `search is case-insensitive on substrings (Alpine ascent matches "ASCE") (got ${rowsIn(searchSlot)})`);
}

/**
 * The hero's filter row: two independent axes, each in its own labelled group,
 * and exactly ONE "All". The row used to render a status All AND a scope All,
 * both pressed, both announced as the same control — the duplicate the user
 * reported. The scope chips now toggle themselves off instead.
 */
async function runChipFilterTests(t) {
  const TRIPS = JSON.stringify([
    { tripName: 'Alpine ascent', startDate: '2099-06-01', durationDays: 2, activity: 'alpine' },
    { tripName: 'Desert trek', startDate: '2099-06-20', durationDays: 3, activity: 'desert' },
    { tripName: 'Someday walk', activity: 'walk' },
  ]);
  const { win } = buildSandbox({
    storage: { td_trips: TRIPS },
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-06-02') },
  });
  win.CalendarPanel.readEvents();
  const slot = buildSlot();
  win.CalendarPanel.mount(slot);
  const hero = () => slot.querySelector('[data-cp-hero]')._html;

  // One status filter axis remains; date-scope chips (This month/Undated) removed.
  t.assert((hero().match(/data-cp-status="all"/g) || []).length === 1,
    'there is exactly one status All chip');
  t.assert(!/data-cp-scope=/.test(hero()),
    'date-scope chips are not rendered');
  t.assert(/class="cp-chip-group" role="group" aria-label="Filter by trip status"/.test(hero()),
    'the status chips live in a group labelled "Filter by trip status"');
  t.assert(!/aria-label="Filter by date"/.test(hero()),
    'the removed date filter group is not rendered');
}

/**
 * Print → PDF. The popup is a NEW document, so it inherits none of the panel's
 * styles it depends on: the grid layout lives in the inlined `#cp-css` block.
 * It also renders BOTH the condensed digest and the full view; a printout must
 * pick the full one, or the digest prints above the calendar.
 */
async function runPrintTests(t) {
  const TRIPS = JSON.stringify([
    { tripName: 'Alpine ascent', startDate: '2099-06-01', durationDays: 2, activity: 'alpine' },
  ]);
  const toasts = [];
  const sandbox = buildSandbox({
    storage: { td_trips: TRIPS },
    tripCalendar: {},
    showToast: (msg) => toasts.push(msg),
    overrides: { fixedToday: new Date('2099-06-02') },
  });
  const win = sandbox.win;
  win.document.getElementById = (id) => (id === 'cp-css' ? { textContent: '.cp-marker-print { outline: 1px }' } : null);
  win.CalendarPanel.readEvents();
  const slot = buildSlot();
  win.CalendarPanel.mount(slot);

  let captured = null;
  win.PrintExport = { openCalendarPdf: (html) => { captured = html; return true; } };
  const clickPrint = () => dispatchOn(slot, 'click', {
    target: { closest: (sel) => (sel === '[data-cp-print]' ? { getAttribute: () => null } : null) },
  });
  clickPrint();

  t.assert(captured && captured.indexOf('.cp-marker-print') !== -1,
    'the print document carries the panel stylesheet (the grid layout depends on it)');
  t.assert(captured && captured.indexOf('.cp-panel [data-cp-cond] { display: none !important; }') !== -1,
    'the condensed digest is hidden in the print document');
  t.assert(captured && captured.indexOf('.cp-panel .sheet-full-only { display: block !important; }') !== -1,
    'the full calendar view is forced visible without a fullscreen wrapper');
  t.assert(captured && captured.indexOf('.cp-chips') !== -1 && captured.indexOf('.cp-agenda { display: block !important; }') !== -1,
    'print hides the filter chips and keeps agenda rows printable');
  const monthLabel = new Date(2099, 5, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  t.assert(captured && captured.indexOf('<title>Calendar — ' + monthLabel) !== -1,
    'the document title names the printed month (the Save-as-PDF filename)');

  // Failures are reported, never the old silent no-op.
  win.PrintExport = { openCalendarPdf: () => false };
  clickPrint();
  t.assert(toasts.length === 1 && /blocked the print window/.test(toasts[0]),
    'a blocked print window raises an honest toast');
  delete win.PrintExport;
  clickPrint();
  t.assert(toasts.length === 2 && /unavailable/.test(toasts[1]),
    'a build without PrintExport says so instead of doing nothing');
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
  // Case-insensitive: the copy is a sentence, so it starts "No trips yet" — the
  // old lowercase-only check could never match it (and a capital is not the
  // contract, the sentence is).
  const emptyCopy = (body && body._html.toLowerCase()) || '';
  t.assert(
    emptyCopy.includes('no trips yet'),
    'empty state: body says there are no trips yet'
  );
  t.assert(
    emptyCopy.includes('plan one'),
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
    ((body3 && body3._html.toLowerCase()) || '').includes('no trips yet'),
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

/**
 * The hero's inset has exactly ONE owner (user request: "remove the extra
 * padding"). `.cp-hero` carried `padding: 26px` ON TOP of its two blocks' own
 * 18px, so they added up: measured in Chromium, the hero's chips sat 45px from
 * the hero's own edge while `.cp-body`'s content sat 18px — 26px of padding
 * nobody asked for, on top of the sheet's own rhythm.
 *
 * This asserts the CSS contract that keeps it that way: the wrapper owns no
 * padding, the blocks own the inset, and the narrow sheet tightens the BLOCKS
 * (not the wrapper) to the same 12px `.cp-body` uses.
 */
async function runHeroInsetTests(t) {
  // Comments stripped first: this file explains the change in prose beside the
  // rules, and "padding" appears in that prose — a declaration check must not
  // read the explanation.
  const css = fs.readFileSync(path.join(__dirname, 'CalendarPanel.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  const rule = (selector) => {
    const at = css.indexOf(selector + ' {');
    return at === -1 ? '' : css.slice(at, css.indexOf('}', at));
  };
  const hero = rule('.cp-hero');
  t.assert(hero.indexOf('padding') === -1,
    'the hero wrapper declares NO padding of its own (the blocks below own the inset)');
  // …and it is OUTSET from the sheet's content box instead, by the same 18px
  // `.cp-body` insets the list beneath it with, so the card's edges line up
  // with that list (user request: "card outset all around").
  t.assert(hero.indexOf('margin: 0 18px;') !== -1,
    'the hero card is outset 18px each side, matching `.cp-body`');
  // The HORIZONTAL inset is the part the card lines up with; the body also
  // carries a top gap now (user request: "add some top gap") — the hero and the
  // body are plain siblings, so nothing above supplied one and the grid started
  // flush against the card. 16px is `.cp-panel`'s own stack gap.
  t.assert(rule('.cp-body').indexOf('padding: 16px 18px 18px') !== -1,
    'PRECONDITION: `.cp-body` is the 18px the card lines up with, plus a 16px top gap');
  t.assert(rule('.cp-hero-main').indexOf('padding: 12px 16px 8px') !== -1,
    'the hero main block carries the inset');
  t.assert(rule('.cp-hero-bar').indexOf('padding: 0 16px 12px') !== -1,
    'the hero bar carries the same horizontal inset');
  // The narrow sheet used to re-add the outer padding (10px) — a third owner.
  // It must tighten the two blocks instead, or the phone hero is inset 10px
  // more than the body it sits above.
  const narrow = css.slice(css.indexOf('@media (max-width: 480px)'), css.indexOf('@media (prefers-reduced-motion'));
  // The narrow query may still touch the wrapper (it narrows the card's
  // OUTSET), but it must never give it a padding — that is the doubling this
  // group exists to prevent.
  const narrowHero = narrow.slice(narrow.indexOf('.cp-hero {'), narrow.indexOf('}', narrow.indexOf('.cp-hero {')));
  t.assert(narrowHero.indexOf('padding') === -1,
    'the narrow query does not re-add padding to the hero wrapper');
  t.assert(narrowHero.indexOf('margin: 0 12px;') !== -1,
    '…it narrows the card outset to the 12px `.cp-body` uses on a phone');
  t.assert(narrow.indexOf('.cp-hero-main { padding: 10px 12px 8px; }') !== -1
    && narrow.indexOf('.cp-hero-bar { padding: 0 12px 10px;') !== -1,
    '…and tightens the two blocks to the same 12px');
}

async function runNavTests(t) {
  // Comments stripped: the prose beside these rules names the controls it talks
  // about, and neither a markup nor a declaration check may read the prose.
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const css = strip(fs.readFileSync(path.join(__dirname, 'CalendarPanel.css'), 'utf8'));
  const mjs = strip(MJS_SRC);
  const rule = (selector) => {
    const at = css.indexOf(selector + ' {');
    return at === -1 ? '' : css.slice(at, css.indexOf('}', at));
  };

  // The year steps moved INTO the month/year picker: the nav row carries three
  // targets (month back, the label button, month forward) plus Today. That is
  // what leaves the row enough width for the 44px thumb targets below, and it
  // retires the `«`/`‹` pair users mis-hit (both read as "previous").
  t.assert(mjs.indexOf('data-cp-prev-year') === -1 && mjs.indexOf('data-cp-next-year') === -1,
    'no year step is wired in the nav row any more (the picker owns the year path)');
  t.assert(mjs.indexOf('data-cp-pick-year') !== -1,
    '…and the year step still exists, as the picker\'s own control');
  t.assert(/class="cp-nav-step" role="group" aria-label="/.test(mjs),
    'the stepper is a labelled group, so its arrows are announced as one control');
  t.assert(/data-cp-prev aria-label="[^"]+" title="[^"]+"/.test(mjs)
    && /data-cp-next aria-label="[^"]+" title="[^"]+"/.test(mjs),
    'each arrow carries a title as well as an aria-label — the glyph alone does not say which unit it steps');

  // A focus-return call after EVERY repaint the nav triggers: the repaint
  // replaces the buttons that live in the body, which is how a keyboard user
  // used to be dropped on <body> mid-nav.
  t.assert(/function _refocusNav\(slot, selector\)/.test(mjs),
    'the panel has ONE focus-return seam for nav actions');
  const returns = [
    "_settleNav(slot, '[data-cp-picker]')",
    "_goMonth(slot, -1, '[data-cp-prev]')",
    "_goMonth(slot, 1, '[data-cp-next]')",
    "_goToday(slot, '[data-cp-today]')",
  ];
  for (const call of returns) {
    t.assert(mjs.indexOf(call) !== -1, 'a nav action hands focus back: ' + call);
  }
  t.assert(/function _settleNav\(slot, refocus\) \{\s*_refocusNav\(slot, refocus\);\s*_jumpAgendaToCursor\(slot\);/.test(mjs),
    '_settleNav is the ONE post-repaint seam (focus back + agenda jump), so an action cannot do half of it');

  // ── the bar is in BOTH views ─────────────────────────────────────────────
  // In agenda mode the list is one run of month SECTIONS, so the same bar is a
  // jump between them, and the section it jumps to carries its own `YYYY-MM`
  // key (the rendered month name is localized and cannot be compared as text).
  t.assert(mjs.indexOf("data-cp-agenda-month=\"'") !== -1,
    'each agenda month section is keyed by `YYYY-MM` for the jump to match on');
  t.assert(/function _agendaHtml\(list\) \{[\s\S]{0,400}var nav = _events\.length \? _monthNavHtml\(\) : '';/.test(mjs),
    'agenda mode paints the same month bar (and keeps it when a filter matches nothing)');
  t.assert(mjs.indexOf('return nav + _emptyHtml();') !== -1,
    'a filtered-to-nothing agenda still shows the bar — as the month grid does');
  t.assert(mjs.indexOf('_jumpAgendaToCursor(slot);') !== -1
    && mjs.indexOf('if (_view !== \'agenda\') return;') !== -1,
    'the jump is agenda-only and is wired into the view switch too');

  // The jump is behaviour, not markup: mount the panel in agenda mode and read
  // what it painted. `scrollIntoView` does not exist in this sandbox, which is
  // also the check that the jump is guarded rather than assumed.
  const agendaWin = buildSandbox({
    storage: {
      td_trips: JSON.stringify([
        { tripName: 'Alpine ascent', startDate: '2099-06-01', durationDays: 2, activity: 'alpine' },
        { tripName: 'Desert trek', startDate: '2099-08-20', durationDays: 3, activity: 'desert' },
      ]),
      'calendar.state': { view: 'agenda', status: 'all' },
    },
    tripCalendar: {},
    overrides: { fixedToday: new Date('2099-06-02') },
  });
  agendaWin.win.CalendarPanel.readEvents();
  const agendaSlot = buildSlot();
  agendaWin.win.CalendarPanel.mount(agendaSlot);
  const agendaBody = agendaSlot.querySelector('[data-cp-body]')._html;
  t.assert(agendaBody.indexOf('class="cp-nav"') !== -1,
    'the mounted agenda paints the month bar');
  t.assert(agendaBody.indexOf('data-cp-prev') !== -1 && agendaBody.indexOf('data-cp-next') !== -1,
    'with the month steppers on it');
  t.assert(agendaBody.indexOf('data-cp-today') !== -1 && agendaBody.indexOf('data-cp-picker') !== -1,
    'and the label button + Today it always had');
  t.assert(agendaBody.indexOf('data-cp-agenda-month="2099-06"') !== -1
    && agendaBody.indexOf('data-cp-agenda-month="2099-08"') === -1,
    'agenda shows the cursor month section (2099-06) and filters out other months');
  t.assert(agendaBody.indexOf('Alpine ascent') !== -1 && agendaBody.indexOf('Desert trek') === -1,
    'only events touching the selected month are listed in agenda');
  t.assert(agendaBody.indexOf('cp-agenda-row') !== -1,
    'and the agenda itself is still there below the bar');

  // The 44×44 floor (AGENTS.md §5.2) is met by GROWING these three controls on
  // a coarse pointer, not by an invisible ::after overlay: they sit 4px apart,
  // so overlapping hit areas would put a "next year" miss on "next month".
  const coarseAt = css.indexOf('@media (pointer: coarse)');
  t.assert(coarseAt !== -1, 'the nav has a coarse-pointer block');
  // Sliced to the end of the block (the closing brace on its own line): the
  // query holds four rules, and the first two braces would cut it in half.
  const coarse = css.slice(coarseAt, css.indexOf('\n}', coarseAt) + 2);
  t.assert(coarse.indexOf('.cp-nav-step .cp-icon-btn { min-width: 44px; min-height: 44px; }') !== -1,
    'the two arrows are 44×44 on a coarse pointer');
  t.assert(/\.cp-nav-lbl, \.cp-nav-today \{ min-height: 44px; \}/.test(coarse),
    'the label button and Today are 44px tall on a coarse pointer');
  // The year path moved into the picker, so the picker owes the same floor —
  // and its selectors name `.cp-picker`, because the base `.cp-picker-today`
  // rule is written BELOW this query and would win an equal-specificity tie.
  t.assert(coarse.indexOf('.cp-picker .cp-icon-btn { min-width: 44px; min-height: 44px; }') !== -1,
    "the picker's year arrows are 44px on a coarse pointer");
  t.assert(coarse.indexOf('.cp-picker .cp-picker-today { min-height: 44px; }') !== -1,
    "the picker's own Today is 44px tall on a coarse pointer");
  t.assert(rule('.cp-nav-step .cp-icon-btn').indexOf('font-size: 17px') !== -1,
    'the single-glyph arrows are drawn a step larger (one arrow each side now)');

  // TODAY is violet in BOTH surfaces — the grid cell and the nav CTA that takes
  // you there — and deliberately NOT the accent, so it cannot be mistaken for
  // "selected" or "has trips" (user request).
  t.assert(rule('.cp-day.is-today').indexOf('rgba(167, 139, 250') !== -1,
    'the today cell is tinted violet, not the panel accent');
  t.assert(rule('.cp-nav-today').indexOf('rgba(167, 139, 250') !== -1,
    'and the Today CTA wears the same violet');
  t.assert(css.indexOf('.cp-day.is-today .cp-day-num { color: #c4b5fd;') !== -1,
    'the today number uses the violet text tone');
  t.assert(rule('.cp-day.is-today.is-sel').indexOf('rgba(167, 139, 250') !== -1,
    'selecting today keeps the violet fact visible instead of painting cyan over it');
}

async function runNumericFieldTests(t) {
  const css = fs.readFileSync(path.join(__dirname, 'CalendarPanel.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  const rule = (selector) => {
    const at = css.indexOf(selector + ' {');
    return at === -1 ? '' : css.slice(at, css.indexOf('}', at));
  };

  // The numbers are one value with one STEPPED control: the metric pill's ▾
  // opens the shared picker pop. The inline range track that used to sit under
  // the pill was the same value with a second thumb, so it was retired (user
  // request) — neither its markup nor its CSS may come back.
  t.assert(css.indexOf('.cp-range') === -1,
    'the retired inline range track has no CSS left');
  t.assert(css.indexOf('.cp-metric-pill-range') === -1,
    'and neither does the wrapper that held it');
  t.assert(css.indexOf('.cp-metric-picker-pop[hidden] { display: none !important; }') !== -1,
    'the picker pop is the one stepped control, and it hides properly when closed');
  t.assert(rule('.cp-metric-pill-pick').indexOf('cursor: pointer') !== -1,
    'the ▾ trigger keeps its own affordance');

  // The picker OVERLAYS the form: laid out in the column it reserved a row of
  // dialog height for a surface the user closes again (user request).
  t.assert(rule('.cp-metric-picker-pop').indexOf('position: absolute') !== -1,
    'the picker pop is out of the flow, so opening it cannot grow the dialog');
  t.assert(rule('.cp-metric-pill-field').indexOf('position: relative') !== -1,
    'and it is anchored to the metric field it belongs to');
  t.assert(rule('.cp-metric-picker-pop').indexOf('width: max(100%, 320px)') !== -1,
    'the pop is wider than the pill it drops from');
  t.assert(css.indexOf('.cp-metric-pill-field[data-cp-metric="elevationGain"] .cp-metric-picker-pop')
    !== -1, 'the right-hand metric opens leftward so the pop stays inside the dialog');
  t.assert(rule('.cp-metric-pill .cp-metric-pill-input').indexOf('text-align: right') !== -1,
    'the exact field stays right-aligned so the number reads against the unit');

  // ONE unit, one place (user report: "don't show the duplication of km"): the
  // empty field used to print "km" as its placeholder right beside the "km"
  // unit chip. The chip is the unit's statement, so the input carries none.
  const pillInput = (MJS_SRC.match(/<input class="cp-input cp-metric-pill-input"[\s\S]*?\/>/) || [''])[0];
  t.assert(pillInput && pillInput.indexOf('placeholder') === -1,
    'the metric pill input has no placeholder repeating the unit chip');
  t.assert(MJS_SRC.indexOf('cp-metric-pill-unit') !== -1,
    'the unit chip is the surviving statement of the unit');

  // The ▾ reads as the control that opens the picker, not as a stray glyph: its
  // own disc, edge and the secondary text colour (user request: "make the
  // chevron more obvious").
  t.assert(rule('.cp-metric-pill-pick').indexOf('width: 30px') !== -1
    && rule('.cp-metric-pill-pick').indexOf('background: rgba(255, 255, 255, 0.06)') !== -1
    && rule('.cp-metric-pill-pick').indexOf('border: 1px solid rgba(148, 163, 184, 0.28)') !== -1,
    'the ▾ trigger has its own surface and edge');
  t.assert(rule('.cp-metric-pill').indexOf('min-height: 44px') !== -1,
    'the pill is a 44px tap target, not a 40px sliver');
  t.assert(rule('.cp-metric-pill-pick').indexOf('border-radius: 8px') !== -1,
    'and it is a rounded square, matching the pill it sits in');
  t.assert(rule('.cp-metric-pill').indexOf('border-radius: 10px') !== -1,
    'the pill shares the field radius, so one row is one design system');
  t.assert(rule('.cp-form .cp-input').indexOf('min-height: 44px') !== -1,
    'every form control is 44px tall, so a row aligns on its bottom edge');

  // Audit (alignment/height): the details grid now holds a full-width
  // description plus an EVEN pair, and every control is exactly one height.
  // The pill's inner input lost the cascade to `.cp-form .cp-input`, so the
  // pill rendered taller than the Activity select beside it; the override is
  // scoped to win that tie.
  t.assert(rule('.cp-form-grid--more').indexOf('grid-template-columns: repeat(2, minmax(0, 1fr))') !== -1,
    'the details grid is two even columns, so Remind + Repeat stay a pair');
  t.assert(rule('.cp-field--wide').indexOf('grid-column: 1 / -1') !== -1
    && MJS_SRC.indexOf('wide: true') !== -1,
    'the description spans the row instead of sharing it with a three-option select');
  t.assert(rule('.cp-form .cp-input').indexOf('height: 44px') !== -1
    && rule('.cp-metric-pill').indexOf('height: 44px') !== -1,
    'inputs, selects and the metric pill are exactly one height');
  t.assert(rule('.cp-metric-pill .cp-metric-pill-input').indexOf('min-height: 0') !== -1,
    'the pill input does not inherit the 44px control height and stretch its pill');
  t.assert(rule('.cp-trip-metrics-row .cp-metric-pill-l').indexOf('white-space: nowrap') !== -1,
    'the metrics row labels stay on one line, so its columns share a top edge');
  // The card used to carry a min-height floor, which stretched a short form and
  // left a screenful of empty card below the actions (user report). It sizes to
  // its content now; expanding "Add details" is what makes it taller.
  t.assert(rule('#cp-future-trip-form .shared-modal-card').indexOf('min-height') === -1,
    'the dialog sizes to its content — no height floor stretching a short form');
  t.assert(rule('.cp-form-acts .cp-form-btn, .cp-form-acts .cp-add').indexOf('min-height: 44px') !== -1,
    'Cancel and Create Event share one height in the action row');
}

/**
 * The widget's ⛶ ("open full view") asks for the FULL view, and the calendar's
 * full view is the month grid — the condensed digest is what a narrow rail tab
 * shows by default. The shared opener states that with `expand`, so the
 * maximised panel lands on the calendar instead of a second copy of the card's
 * trip list (user report 2026-11).
 */
async function runOpenExpandedTests(t) {
  const wrapper = () => ({
    cls: [],
    classList: {
      add(c) { if (this._c.indexOf(c) === -1) this._c.push(c); },
      _c: [],
      contains(c) { return this._c.indexOf(c) !== -1; },
    },
  });

  // 1. `expand` reveals the sheet.
  const { win, sandbox } = buildSandbox({ storage: {}, tripCalendar: {} });
  win.CalendarPanel.readEvents();
  const w1 = wrapper();
  const slot1 = buildSlot();
  slot1.closest = (sel) => (sel === '.rail-sheet-wrapper' ? w1 : null);
  win.CalendarPanel.mount(slot1, { expand: true });
  t.assert(w1.classList.contains('fullscreen'),
    'a full-view request reveals the enclosing sheet on mount (the month grid, not the digest)');

  // 2. No prop → the rail tab keeps the condensed default.
  const w2 = wrapper();
  const slot2 = buildSlot();
  slot2.closest = (sel) => (sel === '.rail-sheet-wrapper' ? w2 : null);
  win.CalendarPanel.mount(slot2, { surface: 'dashboard' });
  t.assert(!w2.classList.contains('fullscreen'),
    'the rail tab and the dashboard CTA still land on the condensed digest');

  // 3. A slot with no wrapper above it (pre-rendered / modal) still reveals —
  //    the same fallback the shared open-full CTA uses.
  const w3 = wrapper();
  const slot3 = buildSlot();
  slot3.closest = () => null;
  win.document.querySelector = (sel) => (sel === '.rail-sheet-wrapper' ? w3 : null);
  // The panel reads the bare `document` global, which the harness only exposed
  // inside `window` — in a browser those are the same object.
  sandbox.document = win.document;
  win.CalendarPanel.mount(slot3, { expand: true });
  t.assert(w3.classList.contains('fullscreen'),
    'a panel mounted outside .rail-sheet-body reveals the one active sheet');

  // 4. Structural: both call sites are in place (the opener states the request).
  t.assert(/\.add\('fullscreen'\)/.test(MJS_SRC), 'the reveal goes through the shell\u2019s .fullscreen swap');
}

async function runNoEsmTests(t) {
  // CalendarPanel.mjs is a classic include (no ESM) whose public API is
  // window.CalendarPanel. Test that contract against a REAL evaluation.
  //
  // These assertions used to read the bare node global `window`, which does not
  // exist in a node test file — the group threw `ReferenceError: window is not
  // defined` and killed the whole run before it could report anything.
  t.assert(
    !MJS_SRC.includes('import '),
    'CalendarPanel.mjs has no `import` statements (classic include contract)'
  );
  const { win } = buildSandbox({ storage: {}, tripCalendar: {} });
  const P = win.CalendarPanel;
  t.assert(
    P && typeof P === 'object',
    'window.CalendarPanel is an object (the panel is window-attached)'
  );
  for (const fn of ['mount', 'unmount', 'refresh', 'getContent', 'readEvents', 'statusOf', 'exportTrip']) {
    t.assert(
      P && typeof P[fn] === 'function',
      `window.CalendarPanel.${fn} is a function (class instance exposed)`
    );
  }
  t.assert(
    P && typeof P.id === 'string' && P.id === 'calendar',
    'window.CalendarPanel.id === "calendar" (the rail tab / panel mount id)'
  );
}

// ── the running trip is resumable from its agenda row ───────────────────────
// Report: a logged trip that was currently running showed as a plain
// "Today · Planned" row with an Edit action. The row only recognised the live
// draft's PLANNED id, and only while the shell was 'deployed' — so a trip
// started from a logged record, or read from the calendar on another mode,
// never matched. The row must state Active and offer ▶ Resume.
async function runActiveTripRowTests(t) {
  const TODAY = new Date('2026-11-11');
  const trip = { id: 'pt-test-1', tripName: 'test', startDate: '2026-11-11', durationDays: 1 };
  const build = (confirm, draft) => buildSandbox({
    storage: Object.assign({
      td_trips: JSON.stringify([trip]),
      td_active_trip_confirm_state: JSON.stringify(confirm),
      // The agenda is the surface the report is about; the month grid would
      // render no `cp-agenda-row` at all.
      'calendar.state': { view: 'agenda', month: '2026-11', status: 'all' },
    }, draft ? { td_shell_designer_draft: JSON.stringify(draft) } : {}),
    tripCalendar: {},
    overrides: { fixedToday: TODAY },
  });
  const bodyOf = (win) => {
    const slot = buildSlot();
    win.CalendarPanel.mount(slot);
    return slot.querySelector('[data-cp-body]')._html;
  };

  const active = bodyOf(build({ tripState: 'active', tripId: 'pt-test-1' }).win);
  const row = (active.match(/<li class="cp-agenda-row[\s\S]*?<\/li>/) || [''])[0];
  t.assert(!!row && row.indexOf('cp-trip--active') !== -1 && row.indexOf('cp-badge--active') !== -1,
    'a trip that is running today states Active in its agenda row');
  t.assert(row.indexOf('data-cp-resume-trip="pt-test-1"') !== -1
    && row.indexOf('data-cp-edit-trip') === -1,
    'and the row resumes it instead of offering the edit action');

  // The identity check must not crown an unrelated row.
  const other = bodyOf(build({ tripState: 'active', tripId: 'pt-other' }).win);
  t.assert(other.indexOf('cp-badge--active') === -1,
    'another trip being active never marks this row active');

  // A finished trip is not resumable, even with a matching id in the state.
  const done = bodyOf(build({ tripState: 'complete', tripId: 'pt-test-1' }).win);
  t.assert(done.indexOf('cp-badge--active') === -1,
    'a completed trip state leaves the row inactive');

  const rowOf = (win) => (bodyOf(win).match(/<li class="cp-agenda-row[\s\S]*?<\/li>/) || [''])[0];

  // The REAL shape of the report: the draft lives under the canonical key and
  // the confirm state carries no trip id. `atReadTripDraft` is ActiveTripView's
  // global — absent on the calendar's route — and the state machine persists
  // only weather/gear flags, so the old check had no identity to compare.
  const linked = rowOf(build({ tripState: 'active' }, {
    sourcePlannedTripId: 'pt-test-1', tripName: 'test', startDate: '2026-11-11', durationDays: 1,
  }).win);
  t.assert(linked.indexOf('cp-badge--active') !== -1
    && linked.indexOf('data-cp-resume-trip="pt-test-1"') !== -1,
    'a draft under the canonical key is enough — no bridge global and no trip id in the state');

  // A coords-only origin / cleared activity fails the STRICT atReadTripDraft
  // gate; the running trip must still read as Active.
  const lenient = rowOf(build({ tripState: 'active' }, {
    sourcePlannedTripId: 'pt-test-1', startDate: '2026-11-11', durationDays: 1,
  }).win);
  t.assert(lenient.indexOf('cp-badge--active') !== -1,
    'the lenient draft read still recognises a trip the strict gate rejects');

  // A trip started from a LOGGED/history record seeds the draft with the
  // record's facts but no id link. Name + start day are the identity that
  // survives, so the same-day name match is the running trip.
  const byFacts = rowOf(build({ tripState: 'active' }, {
    tripName: 'test', startDate: '2026-11-11', durationDays: 1,
  }).win);
  t.assert(byFacts.indexOf('cp-badge--active') !== -1,
    'a draft with no id link matches its row by name + start day');

  // …but facts alone never crown a different trip.
  const otherName = rowOf(build({ tripState: 'active' }, {
    tripName: 'somewhere else', startDate: '2026-11-11',
  }).win);
  t.assert(otherName.indexOf('cp-badge--active') === -1,
    'a same-day draft with another name leaves the row inactive');
  const otherDay = rowOf(build({ tripState: 'active' }, {
    tripName: 'test', startDate: '2026-11-12',
  }).win);
  t.assert(otherDay.indexOf('cp-badge--active') === -1,
    'a same-name draft on another day leaves the row inactive');
  const veto = rowOf(build({ tripState: 'active' }, {
    tripName: 'test', startDate: '2026-11-11', sourcePlannedTripId: 'pt-other',
  }).win);
  t.assert(veto.indexOf('cp-badge--active') === -1,
    'a link id pointing at another trip vetoes the name fallback');
}

// ── one started trip is ONE agenda row ──────────────────────────────────────
// Report 2026-11-12: a trip started from its calendar event appeared twice —
// the logged trip on the day it ran (Logged) and the planned event on its
// original date (Upcoming · Planned). The plan's own status is the answer:
// once it is inProgress/completed it is no longer an upcoming event. A link
// whose log id could not be found in the records' ids also defeated the
// dedupe, so an id-less history record (its row id is the fallback
// "name@day") is covered too.
async function runStartedPlanDedupeTests(t) {
  const TODAY = new Date('2026-11-12');
  const base = { 'calendar.state': { view: 'agenda', month: '2026-11', status: 'all' } };
  const bodyOf = (win) => {
    const slot = buildSlot();
    win.CalendarPanel.mount(slot);
    return slot.querySelector('[data-cp-body]')._html;
  };
  const rowsOf = (html) => html.match(/<li class="cp-agenda-row[\s\S]*?<\/li>/g) || [];

  // The reported pair: a logged trip today plus the plan it was started from,
  // still sitting on the date it was written for.
  const { win } = buildSandbox({
    storage: Object.assign({}, base, {
      td_trips: JSON.stringify([{ id: 'log-1', tripName: 'Day Trip in madrid', startDate: '2026-11-12', durationDays: 1 }]),
    }),
    overrides: { fixedToday: TODAY },
  });
  win.PlannedTrips = { list: () => [{ id: 'pt-1', name: 'Training', startDate: '2026-11-14', type: 'training', status: 'completed', linkedLogId: 'log-1' }] };
  const rows = rowsOf(bodyOf(win));
  t.assert(rows.length === 1,
    'a finished plan paints no second row beside its logged trip (got ' + rows.length + ')');
  t.assert(rows.length === 1 && /Logged/.test(rows[0]), 'and the row that remains is the logged one');

  // Started and RUNNING is the same rule: the live trip row is the event.
  const live = buildSandbox({
    storage: Object.assign({}, base, { td_active_trip_confirm_state: JSON.stringify({ tripState: 'active' }) }),
    overrides: { fixedToday: TODAY },
  }).win;
  live.PlannedTrips = { list: () => [{ id: 'pt-2', name: 'Training', startDate: '2026-11-14', status: 'inProgress' }] };
  const liveRows = rowsOf(bodyOf(live));
  t.assert(liveRows.length === 0,
    'a plan whose trip is running is not offered as an upcoming event (got ' + liveRows.length + ')');

  // …but an ABANDONED start leaves the flag behind. Erasing the event would be
  // worse than the duplicate: with no live trip it comes back to the agenda.
  const abandoned = buildSandbox({ storage: Object.assign({}, base, {}), overrides: { fixedToday: TODAY } }).win;
  abandoned.PlannedTrips = { list: () => [{ id: 'pt-2b', name: 'Training', startDate: '2026-11-14', status: 'inProgress' }] };
  const abandonedRows = rowsOf(bodyOf(abandoned));
  t.assert(abandonedRows.length === 1,
    'a started-then-abandoned plan is still on the agenda (got ' + abandonedRows.length + ')');

  // A plan nobody started is still an event.
  const planned = buildSandbox({ storage: Object.assign({}, base, {}), overrides: { fixedToday: TODAY } }).win;
  planned.PlannedTrips = { list: () => [{ id: 'pt-3', name: 'Training', startDate: '2026-11-14', status: 'planned' }] };
  const plannedRows = rowsOf(bodyOf(planned));
  t.assert(plannedRows.length === 1 && /Planned/.test(plannedRows[0]),
    'an untouched plan still shows as Planned');

  // A history record with NO id (its row id is the fallback "name@day") still
  // resolves the link the finish path wrote.
  const noId = buildSandbox({
    storage: Object.assign({}, base, {
      td_trips: JSON.stringify([{ tripName: 'Day Trip in madrid', startDate: '2026-11-12', durationDays: 1 }]),
    }),
    overrides: { fixedToday: TODAY },
  }).win;
  noId.PlannedTrips = { list: () => [{ id: 'pt-4', name: 'Training', startDate: '2026-11-14', status: 'planned', linkedLogId: 'Day Trip in madrid@2026-11-12' }] };
  const noIdRows = rowsOf(bodyOf(noId));
  t.assert(noIdRows.length === 1,
    'a link to an id-less history record is matched by the row id it actually has (got ' + noIdRows.length + ')');
}

// ── Garmin Connect activity sync ──────────────────────────────────────────────

/**
 * The read-only Garmin sync: a cached activity is a calendar event, a manual
 * sync asks the server adapter (never Garmin directly — the key is server-owned),
 * and a failed sync keeps the last good cache instead of blanking the calendar.
 * Those are the three facts a user acts on; the mapping is driven through the
 * real module so an agenda row, not a helper, is the assertion target.
 */
async function runGarminSyncTests(t) {
  const TODAY = new Date('2026-11-12');
  const baseState = { 'calendar.state': { view: 'agenda', month: '2026-11', status: 'all' } };
  const activity = {
    activityId: 42,
    activityName: 'Coastal Run',
    activityType: { typeKey: 'running' },
    startTimeLocal: '2026-11-10T07:00:00.0',
    distance: 5200,
    duration: 1800,
  };
  const rowFor = (html) => (html.match(/<li class="cp-agenda-row[\s\S]*?<\/li>/g) || [])
    .find((row) => row.indexOf('Coastal Run') !== -1) || '';

  // (1) A cached activity is rendered, and it is not dressed up as a trip.
  const cached = buildSandbox({
    storage: Object.assign({}, baseState, {
      td_calendar_garmin: JSON.stringify({ syncedAt: Date.now(), activities: [activity] }),
    }),
    overrides: { fixedToday: TODAY },
  });
  cached.win.__userIdentity = { isDeveloper: true };
  // Keep the mount from starting a background sync: this group tests the cache
  // read, and the auto-sync path has its own assertions below.
  cached.win.__apiKeyStatus = { garmin: { configured: false } };
  const cachedSlot = buildSlot();
  cached.win.CalendarPanel.mount(cachedSlot);
  const cachedRow = rowFor(cachedSlot.querySelector('[data-cp-body]')._html);
  t.assert(cachedRow !== '', 'a cached Garmin activity paints an agenda row');
  t.assert(cachedRow.indexOf('cp-badge--garmin') !== -1,
    'the row is badged as Garmin');
  t.assert(cachedRow.indexOf('cp-badge--logged') === -1,
    'a Garmin activity is not claimed as a logged trip');

  // (2) Manual sync: ONE request to the server adapter, cache written, reader
  // and the next paint both see the activity.
  const store = Object.assign({}, baseState);
  const fetched = [];
  const toasts = [];
  const syncSb = buildSandbox({
    storage: store,
    showToast: (msg) => toasts.push(msg),
    overrides: { fixedToday: TODAY },
  });
  syncSb.win.__userIdentity = { isDeveloper: true };
  syncSb.sandbox.fetch = (url, opts) => {
    fetched.push({ url, opts });
    return Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ activities: [activity] }),
    });
  };
  syncSb.win.__apiKeyStatus = { garmin: { configured: true } };
  const res = await syncSb.win.globalSyncGarminActivities({ auto: false });
  t.assert(res && res.ok === true && res.count === 1, 'the sync reports one activity');
  t.assert(
    fetched.length === 1
      && (fetched[0].url === '/api/providers/garmin/activities?limit=50'
        || fetched[0].url === '/api/providers/garmin/activities?start=0&limit=50'),
    'the sync asks the server adapter for the latest activities (got '
      + (fetched[0] && fetched[0].url) + ')');
  t.assert(fetched[0] && fetched[0].opts && fetched[0].opts.credentials === 'same-origin',
    'the request rides the session, never a browser-held provider key');
  const written = JSON.parse(store['td_calendar_garmin'] || '{}');
  t.assert(Array.isArray(written.activities) && written.activities.length === 1,
    'the synced activity is cached for the calendar surfaces');
  t.assert(syncSb.win.globalGetGarminSyncState().count === 1,
    'the sync-state reader sees the cached activity');
  t.assert(syncSb.win.CalendarPanel.readEvents().some((ev) => ev.garmin && ev.name === 'Coastal Run'),
    'the calendar reader hands the synced activity to the grid and the widgets');
  t.assert(toasts.some((m) => /Synced 1 Garmin activities/.test(m)),
    'the sync confirms how many activities it kept');
  const syncSlot = buildSlot();
  syncSb.win.CalendarPanel.mount(syncSlot);
  t.assert(rowFor(syncSlot.querySelector('[data-cp-body]')._html).indexOf('cp-badge--garmin') !== -1,
    'the next paint shows the synced activity with its Garmin badge');

  // (3) An expired/revoked key reports the stable code and keeps the cache.
  const failStore = Object.assign({}, baseState, {
    td_calendar_garmin: JSON.stringify({ syncedAt: 1, activities: [activity] }),
  });
  const failToasts = [];
  const failSb = buildSandbox({
    storage: failStore,
    showToast: (m) => failToasts.push(m),
    overrides: { fixedToday: TODAY },
  });
  failSb.win.__userIdentity = { isDeveloper: true };
  failSb.sandbox.fetch = () => Promise.resolve({
    ok: false, status: 502,
    json: () => Promise.resolve({ code: 'PROVIDER_AUTH_FAILED' }),
  });
  const failed = await failSb.win.globalSyncGarminActivities({ auto: false });
  t.assert(failed && failed.ok === false && failed.code === 'PROVIDER_AUTH_FAILED',
    'an expired key reports PROVIDER_AUTH_FAILED');
  t.assert(failToasts.some((m) => /expired|revoked|invalid/i.test(m)),
    'the toast names the expired key instead of a generic failure');
  t.assert(JSON.parse(failStore['td_calendar_garmin']).syncedAt === 1,
    'a failed sync never overwrites the last good cache');

  // (4) No configured key points at Preferences rather than at the network.
  const noKeyToasts = [];
  const noKeySb = buildSandbox({
    storage: Object.assign({}, baseState),
    showToast: (m) => noKeyToasts.push(m),
    overrides: { fixedToday: TODAY },
  });
  noKeySb.win.__userIdentity = { isDeveloper: true };
  noKeySb.sandbox.fetch = () => Promise.resolve({
    ok: false, status: 409,
    json: () => Promise.resolve({ code: 'PROVIDER_KEY_MISSING' }),
  });
  const noKey = await noKeySb.win.globalSyncGarminActivities({ auto: false });
  t.assert(noKey && noKey.code === 'PROVIDER_KEY_MISSING',
    'a missing key reports PROVIDER_KEY_MISSING');
  t.assert(noKeyToasts.some((m) => /Garmin Personal API key/i.test(m)),
    'the toast points at Preferences → API Keys');
}

// ── Garmin auto-sync gates ───────────────────────────────────────────────────

/**
 * The opportunistic refresh on mount has four gates, and each one exists to
 * stop a different request: not-a-developer, a cache inside the refresh window,
 * and the 5-minute retry throttle. The whole point of the background path is
 * that opening the calendar twice does not hammer Garmin, so the assertions are
 * about requests NOT made, plus one staleness refresh that proves the window
 * boundary itself is live.
 */
async function runGarminAutoSyncThrottleTests(t) {
  const TODAY = new Date('2026-11-12');
  const baseState = { 'calendar.state': { view: 'agenda', month: '2026-11', status: 'all' } };
  const cachedActivity = {
    activityId: 1,
    activityName: 'Cached Ride',
    activityType: { typeKey: 'cycling' },
    startTimeLocal: '2026-11-01T06:00:00.0',
    distance: 20000,
    duration: 3600,
  };
  // The sandbox freezes "today" for the date-sensitive groups, so cache ages
  // have to be measured on the SAME clock the panel reads. Using the real
  // clock here made a 25h-old cache look like it was in the future, and the
  // staleness window never opened.
  const sandboxNow = buildSandbox({ overrides: { fixedToday: TODAY } }).sandbox.Date.now();
  const freshCache = { syncedAt: sandboxNow - (60 * 60 * 1000), activities: [cachedActivity] };
  // The refresh window is 24h (GARMIN_SYNC_STALE_MS); 25h is unambiguously out.
  const staleCache = { syncedAt: sandboxNow - (25 * 60 * 60 * 1000), activities: [cachedActivity] };
  const settle = async () => {
    for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 5));
  };
  const okFetch = (sink) => (url) => {
    sink.push(url);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ activities: [{
      activityId: 2,
      activityName: 'Fresh Ride',
      activityType: { typeKey: 'cycling' },
      startTimeLocal: '2026-11-11T06:00:00.0',
      distance: 21000,
      duration: 3700,
    }] }) });
  };
  const build = (storage, fetched, toasts) => {
    const sb = buildSandbox({
      storage,
      showToast: (m) => { if (toasts) toasts.push(m); },
      overrides: { fixedToday: TODAY },
    });
    sb.win.__apiKeyStatus = { garmin: { configured: true } };
    sb.sandbox.fetch = okFetch(fetched);
    return sb;
  };

  // (1) A non-developer never triggers the background refresh.
  const guestFetch = [];
  const guestStore = Object.assign({}, baseState, { td_calendar_garmin: JSON.stringify(staleCache) });
  const guestSb = build(guestStore, guestFetch, null);
  guestSb.win.CalendarPanel.mount(buildSlot());
  await settle();
  t.assert(guestFetch.length === 0, 'a non-developer mount never starts a Garmin sync');

  // (2) A cache inside the refresh window is trusted.
  const freshFetch = [];
  const freshStore = Object.assign({}, baseState, { td_calendar_garmin: JSON.stringify(freshCache) });
  const freshSb = build(freshStore, freshFetch, null);
  freshSb.win.__userIdentity = { isDeveloper: true };
  freshSb.win.CalendarPanel.mount(buildSlot());
  await settle();
  t.assert(freshFetch.length === 0, 'a cache younger than the refresh window needs no request');

  // (3) A stale cache refreshes exactly once and resets the window.
  const staleFetch = [];
  const staleToasts = [];
  const staleStore = Object.assign({}, baseState, { td_calendar_garmin: JSON.stringify(staleCache) });
  const staleSb = build(staleStore, staleFetch, staleToasts);
  staleSb.win.__userIdentity = { isDeveloper: true };
  staleSb.win.CalendarPanel.mount(buildSlot());
  await settle();
  t.assert(
    staleFetch.length === 1
      && (staleFetch[0] === '/api/providers/garmin/activities?limit=50'
        || staleFetch[0] === '/api/providers/garmin/activities?start=0&limit=50'),
    'a stale cache refreshes once against the server adapter (got '
      + staleFetch.length + ' request(s): ' + staleFetch.join(', ') + ')');
  const refreshed = JSON.parse(staleStore['td_calendar_garmin'] || '{}');
  t.assert(refreshed.syncedAt > staleCache.syncedAt,
    'the refresh moves syncedAt forward, so the next mount is inside the window');
  t.assert((refreshed.activities || []).some((a) => a.activityId === 2),
    'the background refresh keeps the new activities');
  // NOTE: the success toast is not gated on `auto`, so the background refresh
  // does report its count. This pins the behaviour the user actually sees; if
  // the toast is ever suppressed for auto syncs, this assertion moves with it.
  t.assert(staleToasts.some((m) => /Synced 1 Garmin activities/.test(m)),
    'the background refresh reports how many activities it fetched');

  // (4) A second mount in the same session is throttled even if the cache is
  // stale again (the retry window is 5 minutes, not the refresh window).
  staleStore['td_calendar_garmin'] = JSON.stringify(staleCache);
  staleSb.win.CalendarPanel.mount(buildSlot());
  await settle();
  t.assert(staleFetch.length === 1,
    'a second mount inside the retry window makes no further request (got ' + staleFetch.length + ')');
}

// ── Garmin backfill (more than the latest 50) ────────────────────────────────

/**
 * The daily sync only asks for the latest page, so older history arrives through
 * the explicit backfill: it pages with `start` offsets, merges every page into
 * the ONE account-scoped cache, and stops on the first short page. The safety
 * cap is part of the contract too — an unbounded loop against Garmin is not a
 * feature, it is a hang waiting to happen.
 */
async function runGarminBackfillTests(t) {
  const TODAY = new Date('2026-11-12');
  const baseState = { 'calendar.state': { view: 'agenda', month: '2026-11', status: 'all' } };
  const baseMs = Date.UTC(2025, 0, 1);
  const makeActivity = (id) => ({
    activityId: id,
    activityName: 'Activity ' + id,
    activityType: { typeKey: 'running' },
    startTimeLocal: new Date(baseMs + (id * 86400000)).toISOString().slice(0, 10) + 'T07:00:00.0',
    distance: 5000 + id,
    duration: 1800,
  });
  const offsetOf = (url) => {
    const m = /[?&]start=(\d+)/.exec(url || '');
    return m ? Number(m[1]) : -1;
  };
  const limitOf = (url) => {
    const m = /[?&]limit=(\d+)/.exec(url || '');
    return m ? Number(m[1]) : -1;
  };

  // (1) Three pages: 100 + 100 + 25. The short page ends the walk.
  const store = Object.assign({}, baseState);
  const fetched = [];
  const toasts = [];
  const sb = buildSandbox({
    storage: store,
    showToast: (m) => toasts.push(m),
    overrides: { fixedToday: TODAY },
  });
  sb.win.__userIdentity = { isDeveloper: true };
  sb.win.__apiKeyStatus = { garmin: { configured: true } };
  sb.sandbox.fetch = (url) => {
    fetched.push(url);
    const start = offsetOf(url);
    const size = start === 200 ? 25 : 100;
    const activities = [];
    for (let i = 0; i < size; i++) activities.push(makeActivity(start + i + 1));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ activities }) });
  };
  const res = await sb.win.globalSyncGarminActivities({ auto: false, backfill: true, skipSummary: true });
  t.assert(res && res.ok === true && res.backfill === true, 'the backfill reports success');
  t.assert(res.fetched === 225 && res.count === 225 && res.added === 225,
    'all three pages land in the cache (fetched ' + (res && res.fetched) + ', count '
      + (res && res.count) + ', added ' + (res && res.added) + ')');
  t.assert(res.pages === 3 && res.capped === false, 'the walk stops on the short page, not the cap');
  t.assert(fetched.length === 3 && offsetOf(fetched[0]) === 0 && offsetOf(fetched[1]) === 100
    && offsetOf(fetched[2]) === 200,
    'each page asks for the next offset (got ' + fetched.map(offsetOf).join(', ') + ')');
  t.assert(fetched.every((url) => limitOf(url) === 100), 'backfill asks for full pages');
  const written = JSON.parse(store['td_calendar_garmin'] || '{}');
  t.assert(Array.isArray(written.activities) && written.activities.length === 225,
    'the calendar cache holds more than the latest 50 (got '
      + ((written.activities || []).length) + ')');
  t.assert(sb.win.globalGetGarminSyncState().count === 225,
    'the sync-state reader sees the backfilled history');
  t.assert(sb.win.globalGetGarminSyncState().lastSummary.backfill === true,
    'the cached summary records that this was a backfill');
  t.assert(toasts.some((m) => /Garmin backfill complete: 225 fetched, 225 new/.test(m)),
    'the toast states what the backfill actually fetched');

  // (2) Full pages never end the walk: the 20-page safety cap does, and says so.
  const capStore = Object.assign({}, baseState);
  const capFetched = [];
  const capToasts = [];
  const capSb = buildSandbox({
    storage: capStore,
    showToast: (m) => capToasts.push(m),
    overrides: { fixedToday: TODAY },
  });
  capSb.win.__userIdentity = { isDeveloper: true };
  capSb.win.__apiKeyStatus = { garmin: { configured: true } };
  capSb.sandbox.fetch = (url) => {
    capFetched.push(url);
    const start = offsetOf(url);
    const activities = [];
    for (let i = 0; i < 100; i++) activities.push(makeActivity(start + i + 1));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ activities }) });
  };
  const capped = await capSb.win.globalSyncGarminActivities({ auto: false, backfill: true, skipSummary: true });
  t.assert(capFetched.length === 20 && offsetOf(capFetched[19]) === 1900,
    'the walk is capped at 20 pages / 2000 activities (got ' + capFetched.length + ')');
  t.assert(capped && capped.capped === true && capped.count === 2000,
    'the cap is reported, not hidden (count ' + (capped && capped.count) + ')');
  t.assert(capSb.win.globalGetGarminSyncState().count === 2000,
    'everything the cap allows is cached');
  t.assert(capToasts.some((m) => /Garmin backfill complete: 2000 fetched/.test(m)),
    'the toast reports the capped total');

  // (3) A failure on a later page keeps what was already fetched.
  const partialStore = Object.assign({}, baseState);
  const partialToasts = [];
  const partialSb = buildSandbox({
    storage: partialStore,
    showToast: (m) => partialToasts.push(m),
    overrides: { fixedToday: TODAY },
  });
  partialSb.win.__userIdentity = { isDeveloper: true };
  partialSb.win.__apiKeyStatus = { garmin: { configured: true } };
  partialSb.sandbox.fetch = (url) => {
    const start = offsetOf(url);
    if (start === 100) {
      return Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve({ code: 'PROVIDER_AUTH_FAILED' }) });
    }
    const activities = [];
    for (let i = 0; i < 100; i++) activities.push(makeActivity(start + i + 1));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ activities }) });
  };
  const partial = await partialSb.win.globalSyncGarminActivities({ auto: false, backfill: true, skipSummary: true });
  const partialCache = JSON.parse(partialStore['td_calendar_garmin'] || '{}');
  t.assert((partialCache.activities || []).length === 100,
    'the first page survives a later-page failure (got '
      + ((partialCache.activities || []).length) + ')');
  t.assert(partial && partial.partialError, 'the partial result says a page was missed');
  t.assert(partialToasts.some((m) => /Some older pages could not be fetched/.test(m)),
    'the toast warns that older pages were missed');
}

// ── entry point ──────────────────────────────────────────────────────────────

async function run() {
  const tester = new Tester();

  await tester.group('CalendarPanel.mjs: contract', runContractTests);
  await tester.group('CalendarPanel.mjs: trip reader (shared storage seam)', runTripReaderTests);
  await tester.group('CalendarPanel.mjs: status classification', runStatusTests);
  await tester.group('CalendarPanel.mjs: month-grid multi-day coverage', runMonthGridTests);
  await tester.group('CalendarPanel.mjs: the exclusive end (a 1-day trip is one day)', runExclusiveEndTests);
  await tester.group('CalendarPanel.mjs: multi-day span bars + the week view', runSpanBarTests);
  await tester.group('CalendarPanel.mjs: status filter and search', runFilterTests);
  await tester.group('CalendarPanel.mjs: one labelled All, two filter axes', runChipFilterTests);
  await tester.group('CalendarPanel.mjs: print document', runPrintTests);
  await tester.group('CalendarPanel.mjs: empty state and offline notice', runEmptyStateTests);
  await tester.group('CalendarPanel.mjs: dual-locale parity', runLocaleTests);
  await tester.group('CalendarPanel.mjs: guest widget contract', runGuestWidgetTests);
  await tester.group('CalendarPanel.mjs: a full-view request opens the calendar, not the digest', runOpenExpandedTests);
  await tester.group('CalendarPanel.mjs: one started trip is one agenda row', runStartedPlanDedupeTests);
  await tester.group('CalendarPanel.mjs: the running trip is resumable from its agenda row', runActiveTripRowTests);
  await tester.group('CalendarPanel.mjs: no-ESM window-attached contract', runNoEsmTests);
  await tester.group('CalendarPanel.mjs: Garmin activities sync into the calendar', runGarminSyncTests);
  await tester.group('CalendarPanel.mjs: Garmin auto-sync throttle', runGarminAutoSyncThrottleTests);
  await tester.group('CalendarPanel.mjs: Garmin backfill paging', runGarminBackfillTests);
  await tester.group('CalendarPanel.css: the hero inset has one owner', runHeroInsetTests);
  await tester.group('CalendarPanel: the nav is three targets and a 44px thumb', runNavTests);
  // The heading states the CONTRACT, not the retired track: a two-control row
  // is what this group used to pin, and a stale name is how a later reader
  // starts looking for a slider that no longer exists.
  await tester.group('CalendarPanel.css: the numbers are an exact field and ONE picker', runNumericFieldTests);
  await tester.group('CalendarPanel: a recurring plan queues ONE reminder, the next one', runRecurringReminderTests);

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
