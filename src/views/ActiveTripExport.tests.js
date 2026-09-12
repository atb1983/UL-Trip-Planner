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

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);