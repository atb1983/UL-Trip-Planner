/**
 * ActiveTripExport.tests.js — focused tests for the finished-trip archive +
 * PDF-export data flow (pitch gating, hazard snapshot, auto-name skip).
 * ============================================================================
 * These behaviors live in ActiveTripView.mjs (atComposeArchiveEntry,
 * atArchiveCompletedTrip, atBuildExportReport) and feed
 * js/print-export.mjs. Pinned here with a minimal vm sandbox so the
 * archive/export contract stays covered independently of the large
 * ActiveTripView.tests.js harness.
 *
 * Run: node src/views/ActiveTripExport.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const VIEW_DIR = __dirname;
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function stripEsm(src) {
  return src.split('\n').filter(function (line) {
    return !/^\s*import\b/.test(line);
  }).join('\n').replace(/^\s*export\s+/gm, '');
}

// Minimal document: the module only touches the DOM inside guarded
// boot/listener code; every query resolves to null and element factories
// return inert stubs so module evaluation + atInit() never throw.
function makeMinDocument() {
  const inertEl = {
    innerHTML: '', textContent: '', style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
    appendChild() {}, removeChild() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {}, focus() {}, closest() { return null; },
  };
  return {
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return Object.assign({}, inertEl); },
    createTextNode() { return {}; },
    body: inertEl,
    head: inertEl,
    addEventListener() {}, removeEventListener() {},
  };
}

function buildSandbox(customWindow) {
  const lsStore = customWindow && customWindow.__lsStore ? customWindow.__lsStore : {};
  const ls = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem(k, v) { lsStore[k] = String(v); },
    removeItem(k) { delete lsStore[k]; },
  };
  const win = Object.assign({
    localStorage: ls,
    __lsStore: lsStore,
    addEventListener() {}, removeEventListener() {},
    setTimeout(fn) { return setTimeout(fn, 0); },
    clearTimeout() {},
    console: console,
    CustomEvent: function () {},
    dispatchEvent() {},
    alert() {},
    open() { return null; },
  }, customWindow || {});
  win.localStorage = ls;
  win.__lsStore = lsStore;
  const sandbox = {
    window: win,
    document: makeMinDocument(),
    console: console,
    setTimeout(fn) { return setTimeout(fn, 0); },
    clearTimeout() {},
    Date: Date,
    Math: Math,
    JSON: JSON,
    parseInt, parseFloat, isNaN, isFinite,
  };
  vm.createContext(sandbox);
  // Include order mirrors index-shell.html: map card → AT state/calculations
  // → TripSummaryChips → ActiveTripView.
  const mapCardSrc = fs.readFileSync(path.join(VIEW_DIR, '..', 'components', 'TripMapPreviewCard.mjs'), 'utf8');
  vm.runInContext(stripEsm(mapCardSrc), sandbox);
  vm.runInContext(stripEsm(fs.readFileSync(path.join(VIEW_DIR, 'active-trip', 'state.mjs'), 'utf8')), sandbox);
  vm.runInContext(stripEsm(fs.readFileSync(path.join(VIEW_DIR, 'active-trip', 'calculations.mjs'), 'utf8')), sandbox);
  vm.runInContext(stripEsm(fs.readFileSync(path.join(VIEW_DIR, '..', 'components', 'TripSummaryChips.mjs'), 'utf8')), sandbox);
  const atSrc = fs.readFileSync(path.join(VIEW_DIR, 'ActiveTripView.mjs'), 'utf8');
  vm.runInContext(stripEsm(atSrc), sandbox);
  return sandbox;
}

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  const t = { assert: (cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } } };
  fn(t);
}
function assert(t, cond, msg) { t.assert(cond, msg); }

// ── Tests ────────────────────────────────────────────────────────────────
group('atComposeArchiveEntry: pitch snapshot gated on the guide being shown', (t) => {
  const win = { __lsStore: {} };
  const sb = buildSandbox(win);
  const draft = { origin: 'Yosemite', activity: 'hike', startDate: new Date(Date.now() + 86400000).toISOString(), durationDays: 2, intensity: 'mod' };

  // (a) Guide NOT shown → no pitch snapshot, no fabricated export data.
  const entryA = sb.window.atComposeArchiveEntry(JSON.parse(JSON.stringify(draft)), {});
  t.assert(entryA && typeof entryA === 'object', 'archive entry forms');
  t.assert(!entryA.pitch || Object.keys(entryA.pitch).length === 0, 'no pitch snapshot when the Pitch Guide was never shown');

  // (b) Guide shown (marker set) → pitch snapshot forms. The result payload
  //     carries the trip's weather so the snapshot can score the camp
  //     conditions. Composing alone (the finish PREVIEW also composes) must
  //     NOT consume the marker — the ARCHIVE write consumes it, otherwise
  //     the preview would leave the archived entry without a pitch snapshot.
  sb.window.localStorage.setItem('td_pitch_guide_shown', '1');
  const entryB = sb.window.atComposeArchiveEntry(JSON.parse(JSON.stringify(draft)), { weather: { current: { temp: 15, wind: 8, rain: 10 } } });
  t.assert(entryB && entryB.pitch && typeof entryB.pitch.score === 'number', 'pitch snapshot forms when the guide was shown (score ' + (entryB && entryB.pitch && entryB.pitch.score) + ')');
  t.assert(sb.window.localStorage.getItem('td_pitch_guide_shown') === '1',
    'compose alone does NOT consume the marker (the finish preview also composes)');

  // (c) The archive write consumes the per-trip marker, and the archived
  //     entry keeps the pitch snapshot the preview showed.
  sb.window.atArchiveCompletedTrip(JSON.parse(JSON.stringify(draft)), { weather: { current: { temp: 15, wind: 8, rain: 10 } } });
  t.assert(sb.window.localStorage.getItem('td_pitch_guide_shown') === null,
    'per-trip marker consumed when the trip is archived');
  var archived = JSON.parse(sb.window.localStorage.getItem('mission_history_logs') || '[]')[0];
  t.assert(archived && archived.pitch && typeof archived.pitch.score === 'number',
    'archived entry keeps the pitch snapshot (finished trips show the Pitch card)');
});

group('atComposeArchiveEntry: hazard advisories + deductions survive into the archive', (t) => {
  const win = { __lsStore: {} };
  const sb = buildSandbox(win);
  const draft = { origin: 'Yosemite', activity: 'hike', startDate: new Date(Date.now() + 86400000).toISOString(), durationDays: 1, intensity: 'high' };
  const entry = sb.window.atComposeArchiveEntry(JSON.parse(JSON.stringify(draft)), {});
  t.assert(entry && typeof entry === 'object', 'archive entry forms');
  t.assert(Array.isArray(entry.advisories), 'advisories array embedded (hazards exportable)');
  t.assert(Array.isArray(entry.deductions), 'score deductions embedded');
});

group('atComposeArchiveEntry: auto-generated designer name is not the archive title', (t) => {
  const win = { __lsStore: {} };
  const sb = buildSandbox(win);
  // tripNameAuto: true = the designer auto-generated placeholder.
  const draft = { origin: '38.98,-3.92', originName: 'My Location', activity: 'walk', durationDays: 2, tripName: 'Leisurely Walk Weekend', tripNameAuto: true };
  const entry = sb.window.atComposeArchiveEntry(JSON.parse(JSON.stringify(draft)), {});
  t.assert(entry && entry.title !== 'Leisurely Walk Weekend', 'auto-generated name skipped (title = ' + (entry && entry.title) + ')');
  // A user-typed name (no auto marker) stays authoritative.
  const draft2 = { origin: '38.98,-3.92', activity: 'hike', durationDays: 2, tripName: 'My Real Trip', tripNameAuto: false };
  const entry2 = sb.window.atComposeArchiveEntry(JSON.parse(JSON.stringify(draft2)), {});
  t.assert(entry2 && entry2.title === 'My Real Trip', 'user-typed name stays the archive title');
});

group('atBuildExportReport: pitch only when the guide was shown', (t) => {
  const win = { __lsStore: {} };
  const sb = buildSandbox(win);
  // Seed a draft so atReadTripDraft resolves.
  const draft = { origin: 'Yosemite', originName: 'Yosemite', activity: 'hike', startDate: new Date(Date.now() + 86400000).toISOString(), durationDays: 2, intensity: 'mod', forecastSource: 'live', pitch: { score: 90, wind: 8 } };
  sb.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
  const reportA = sb.window.atBuildExportReport();
  t.assert(!reportA.pitch, 'live export omits pitch when the guide was never shown');
  sb.window.localStorage.setItem('td_pitch_guide_shown', '1');
  const reportB = sb.window.atBuildExportReport();
  t.assert(reportB && reportB.pitch && reportB.pitch.score === 90, 'live export includes pitch once the guide is shown');
});

// ── C7: the plain-report fallback carries the FULL structured journal ─────
group('atBuildExportReport: the report journal is the structured journal, not just quick notes', (t) => {
  const draft = { origin: 'Yosemite', originName: 'Yosemite', activity: 'hike', durationDays: 2, intensity: 'mod' };
  const journalState = {
    tripName: 'Ridge Traverse',
    days: { D0: { moments: [{ text: 'Summit at dawn' }], notes: 'Cold night' } },
  };

  // (a) With the journal widget's payload bridge present, the report carries
  //     the SAME payload the composed pack builds, plus the quick notes.
  const sb = buildSandbox({
    __lsStore: {
      td_shell_designer_draft: JSON.stringify(draft),
      td_active_trip_journal: JSON.stringify(journalState),
      td_active_trip_journal_notes: JSON.stringify([{ text: 'saw a fox' }]),
    },
    JournalService: { readJournalState: function () { return journalState; } },
    _jfJournalPdfPayload: function (state, trip) {
      return {
        tripName: state.tripName,
        days: [{ title: 'Day 1', moments: (state.days.D0 && state.days.D0.moments) || [], notes: state.days.D0.notes }],
        origin: trip && trip.origin,
      };
    },
  });
  const report = sb.window.atBuildExportReport();
  t.assert(report && report.journal && typeof report.journal === 'object' && !Array.isArray(report.journal),
    'the report journal is the structured payload, not the quick-notes array');
  t.assert(report.journal && report.journal.tripName === 'Ridge Traverse', 'the payload carries the journal name');
  t.assert(report.journal && Array.isArray(report.journal.days) && report.journal.days.length === 1
    && report.journal.days[0].moments[0].text === 'Summit at dawn',
    'the fallback page carries the day moments (they used to be absent from the plain report)');
  t.assert(report.journal && Array.isArray(report.journal.quickNotes)
    && report.journal.quickNotes[0].text === 'saw a fox',
    'the quick notes ride along under their own key — the user\u2019s own words are never dropped');

  // (b) No payload bridge (journal widget never loaded) → the previous
  //     behaviour stands rather than throwing.
  const sb2 = buildSandbox({
    __lsStore: {
      td_shell_designer_draft: JSON.stringify(draft),
      td_active_trip_journal_notes: JSON.stringify([{ text: 'solo note' }]),
    },
  });
  const report2 = sb2.window.atBuildExportReport();
  t.assert(Array.isArray(report2.journal) && report2.journal[0].text === 'solo note',
    'without the bridge the report journal degrades to the quick-notes list');

  // (c) A corrupt journal key must not break the report.
  const sb3 = buildSandbox({
    __lsStore: {
      td_shell_designer_draft: JSON.stringify(draft),
      td_active_trip_journal: '{not json',
      td_active_trip_journal_notes: JSON.stringify([{ text: 'kept' }]),
    },
    JournalService: { readJournalState: function () { throw new Error('boom'); } },
    _jfJournalPdfPayload: function () { return { days: [] }; },
  });
  let threw = null;
  let report3 = null;
  try { report3 = sb3.window.atBuildExportReport(); } catch (e) { threw = e; }
  t.assert(threw === null, 'a throwing journal service does not break the export report');
  t.assert(report3 && Array.isArray(report3.journal) && report3.journal[0].text === 'kept',
    'a failed journal read falls back to the quick notes');
});

// ── The Export PDF subject (user report: "active trip -> export PDF it is
// showing data and a trip from older trips! instead of the active trip") ────
// globalDownloadTripSummary (src/utils/GlobalPdf.html) composes the report
// (`atBuildExportReport` — always the LIVE draft) with the journal widget's
// pack pages, and it used to resolve those pages from
// `atReadLatestArchivedTrip()` UNCONDITIONALLY: the first page described the
// active trip and every page after it described the last FINISHED one. The
// rule under test is ONE subject for the whole document — the trip the
// caller is exporting — with the archived entry reached only when there is
// no live trip at all (the history gallery's own export).
function loadGlobalPdfInto(sandbox) {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'src', 'utils', 'GlobalPdf.html'), 'utf8');
  const body = html.replace(/^\s*<script>\s*/i, '').replace(/<\/script>\s*$/i, '');
  vm.runInContext(body, sandbox);
}

/** Drive the real export handler and report the trip it handed to the pages. */
function runExportSubject(seed, opts) {
  const o = opts || {};
  const win = { __lsStore: {} };
  const sb = buildSandbox(win);
  Object.keys(seed).forEach((k) => sb.window.localStorage.setItem(k, seed[k]));
  // `lastApiResult` / `globalPreferenceManager` are bare globals in that file.
  sb.lastApiResult = null;
  sb.globalPreferenceManager = undefined;
  sb.window.globalShowToast = function () {};
  sb.window.JournalService = { readJournalState: function () { return null; } };
  const seen = { pack: null, report: null };
  if (o.noPackBridge !== true) {
    sb.window._jfExportTripPackPdf = function (state, trip) { seen.pack = trip; return true; };
  }
  sb.window.PrintExport = { openTripReport: function (r) { seen.report = r; return true; }, openTripPackPdf: function () { return true; } };
  loadGlobalPdfInto(sb);
  // The Active Trip call site is `globalDownloadTripSummary(ev, atReadTripDraft())`,
  // so the plan-data argument is the trip being exported.
  sb.window.globalDownloadTripSummary(null, o.planData || null);
  return seen;
}

group('globalDownloadTripSummary: the whole PDF describes ONE trip — the one being exported', (t) => {
  const LIVE = JSON.stringify({
    tripName: 'Live Ridge Walk', origin: 'Live Creek', activity: 'hike',
    startDate: '2026-10-01T07:30', durationDays: 1, distance: 12.4, ascent: 640,
  });
  const OLD = JSON.stringify([{
    id: 'log-old-1', title: 'Old Glacier Trek', name: 'Old Glacier Trek',
    origin: 'Old Lake', activity: 'cycle', durationDays: 3, distance: 209.32,
    days: { D0: { notes: 'old day one' } },
  }]);

  // (a) A live trip plus an unrelated archived one → the pages are the LIVE trip.
  const live = runExportSubject({ td_shell_designer_draft: LIVE, trip_dialed_pastLogs_cache: OLD },
    { planData: JSON.parse(LIVE) });
  t.assert(live.pack && live.pack.origin === 'Live Creek',
    'a live trip exports the LIVE trip\u2019s pages (origin ' + (live.pack && live.pack.origin) + ')');
  t.assert(live.pack && Number(live.pack.distance) === 12.4,
    'the pages carry the live trip\u2019s numbers, never the archived trip\u2019s (distance ' + (live.pack && live.pack.distance) + ')');
  t.assert(!live.pack || String(live.pack.title || live.pack.name || '').indexOf('Old') === -1,
    'the archived trip\u2019s name never titles a live export');

  // (b) No live trip (history gallery) → the archived entry is still reachable,
  //     so the history export keeps working.
  const archived = runExportSubject({ trip_dialed_pastLogs_cache: OLD },
    { planData: JSON.parse(OLD)[0] });
  t.assert(archived.pack && archived.pack.origin === 'Old Lake',
    'with no live trip the archived entry is the subject (history export unchanged)');

  // (c) The journal pack bridge is absent (the journal widget never loaded) →
  //     the export must still reach the plain report instead of dying on the
  //     undeclared-`opened` ReferenceError that used to sit on that path.
  let threw = null;
  let fallback = null;
  try { fallback = runExportSubject({ td_shell_designer_draft: LIVE }, { noPackBridge: true, planData: JSON.parse(LIVE) }); } catch (e) { threw = e; }
  t.assert(threw === null, 'no pack bridge \u2192 the handler does not throw (' + (threw && threw.message) + ')');
  t.assert(!!(fallback && fallback.report && fallback.report.origin === 'Live Creek'),
    'no pack bridge \u2192 the plain report is still opened for the same trip');

  // (d) No trip anywhere → the guidance toast path answers and nothing throws.
  let threwEmpty = null;
  try { runExportSubject({}); } catch (e) { threwEmpty = e; }
  t.assert(threwEmpty === null, 'no trip at all \u2192 the handler returns instead of throwing (' + (threwEmpty && threwEmpty.message) + ')');
});

// ── C5: the archived title yields to the name the user just typed ────────
group('atComposeArchiveEntry: the live draft name outranks the journal snapshot', (t) => {
  // (a) The user typed a name; the journal still carries an older one (it was
  //     hydrated from an earlier draft). The typed name must win.
  const sb = buildSandbox({
    __lsStore: {
      td_active_trip_journal: JSON.stringify({ tripName: 'Stale Journal Name', days: { D0: { notes: 'x' } } }),
    },
  });
  const entry = sb.window.atComposeArchiveEntry({ origin: 'Yosemite', activity: 'hike', tripName: 'My Real Trip' }, {});
  t.assert(entry && entry.title === 'My Real Trip',
    'the draft name titles the archive (got ' + (entry && entry.title) + ')');

  // (b) No user name on the draft → the journal name is the honest fallback.
  const sb2 = buildSandbox({
    __lsStore: {
      td_active_trip_journal: JSON.stringify({ tripName: 'Journal Name', days: { D0: { notes: 'x' } } }),
    },
  });
  const entry2 = sb2.window.atComposeArchiveEntry({ origin: 'Yosemite', activity: 'hike' }, {});
  t.assert(entry2 && entry2.title === 'Journal Name',
    'with no draft name the journal name still supplies the title (got ' + (entry2 && entry2.title) + ')');

  // (c) The AUTO-generated placeholder is not a user name: the journal name
  //     still outranks it.
  const sb3 = buildSandbox({
    __lsStore: {
      td_active_trip_journal: JSON.stringify({ tripName: 'Journal Name', days: { D0: { notes: 'x' } } }),
    },
  });
  const entry3 = sb3.window.atComposeArchiveEntry(
    { origin: 'Yosemite', activity: 'hike', tripName: 'Leisurely Walk Weekend', tripNameAuto: true }, {});
  t.assert(entry3 && entry3.title === 'Journal Name',
    'the auto-generated placeholder never counts as the user\u2019s name (got ' + (entry3 && entry3.title) + ')');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);