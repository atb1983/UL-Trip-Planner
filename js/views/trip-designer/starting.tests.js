// starting.tests.js — a trip-start write must ANNOUNCE itself, and an applied
// start must reach the DEPLOYED trip.
//
// The defect this pins (user report: "I updated the start trip time but the
// trip dialer and companion is not updated"): the in-place start editors write
// `td_shell_designer_draft` straight to `localStorage`, and a same-tab
// `localStorage.setItem` fires NO `storage` event — that event only reaches
// OTHER tabs. The Trip Dialer widget and the Trip Prep companion card both
// carry a live-sync subscription list (including `at:draft_saved`), but until
// now nothing dispatched it, so every one of those subscriptions was a
// listener with no producer and the surfaces kept the OLD departure.
//
// The second defect (user report: "I confirm the apply, I get a successfully
// message, but the active trip is still acting as if the start date and time is
// the old one") is narrower and later: `tdFixPastStart` learned about the
// announcement seam, but `tdApplyStartISO` — the choke point the Conditions
// card's recommended start/return pills, the range pill and every WHEN chip
// funnel through — never touched the deployed blob AT ALL. It moved the
// designer's own state store, re-rendered the form and the hero from it, and
// toasted success; the Active Trip reads the draft blob and went on describing
// the previous window.
//
// Whole-module evaluation, not a sliced-out function: `starting.mjs` is a
// plain script (globalThis assignments, no imports), so running its real
// source is what proves the seam is published AND used by the writer. Slicing
// only `tdFixPastStart` would let a broken `tdAnnounceDraftSaved` definition
// pass.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const startingSrc = fs.readFileSync(path.join(__dirname, 'starting.mjs'), 'utf8');
const wiringSrc = fs.readFileSync(path.join(__dirname, 'wiring.mjs'), 'utf8');

let passed = 0;
const failures = [];

/** Run one check, awaiting it, and record the outcome. */
async function check(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (e) {
    failures.push(name + ' \u2014 ' + e.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

function mkStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

/**
 * Evaluate the REAL module in a browser-shaped context: a `window` with
 * localStorage, a dispatch-capturing event target, and NOTHING else. The
 * confirm dialog seam (`window.tdShowTimeChangeConfirm`) is deliberately
 * absent, so `tdFixPastStart` takes its immediate-apply fallback — which is
 * the path a boot without the shared dialog takes.
 */
function build(seedDraft) {
  const events = [];
  const storage = mkStorage({ td_shell_designer_draft: JSON.stringify(seedDraft) });
  const win = {
    localStorage: storage,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = (init || {}).detail; },
    dispatchEvent(ev) { events.push(ev); return true; },
    // The shell's ONE draft-key seam, published by mount.mjs at boot.
    tdDraftKey: () => 'td_shell_designer_draft',
  };
  const sb = { window: win, console };
  vm.createContext(sb);
  vm.runInContext(startingSrc, sb, { filename: 'starting.mjs' });
  return { sb, win, storage, events };
}

/**
 * The `tdApplyStartISO` half: BOTH real modules in one context, with
 * `window === globalThis` (what a browser actually gives you — `build()`
 * above deliberately keeps them apart to model a bare test window).
 *
 * `wiring.mjs` is evaluated too because `tdPatchDeployedDraft` lives there, next
 * to the draft field contract: the apply is only proven end-to-end if the seam
 * it calls is the real one, not a stub that always succeeds.
 */
function buildApply(state, seedDraft) {
  const events = [];
  const storage = mkStorage(seedDraft ? { td_shell_designer_draft: JSON.stringify(seedDraft) } : {});
  const sb = { console };
  // A browser gives the global object its own `window` name. Without this the
  // seam's `typeof window === 'undefined'` guard would refuse every write and
  // the checks below would pass for the wrong reason.
  sb.window = sb;
  sb.localStorage = storage;
  sb.CustomEvent = function CustomEvent(type, init) { this.type = type; this.detail = (init || {}).detail; };
  sb.dispatchEvent = function (ev) { events.push(ev); return true; };
  sb.tdDraftKey = () => 'td_shell_designer_draft';
  vm.createContext(sb);
  vm.runInContext(wiringSrc, sb, { filename: 'wiring.mjs' });
  vm.runInContext(startingSrc, sb, { filename: 'starting.mjs' });
  // The collaborators `tdApplyStartISO` drives. All of them are DESIGNER-only
  // re-renders (summary bar, completion, inspector) — none of them touches the
  // deployed draft, which is the whole point of the seam under test, so
  // stubbing them cannot mask the behaviour being pinned.
  const canvas = { querySelector: () => null };
  sb.tdGetState = () => state;
  sb.tdCloseInlineRangePicker = () => {};
  sb.tdHideRecommendedTip = () => {};
  sb.tdRefreshWhenSummary = () => {};
  sb.tdRefreshCompletion = () => {};
  sb.tdScheduleInspectorRefresh = () => {};
  return { sb, storage, events, canvas };
}

const DEPLOYED = {
  origin: 'Lone Pine, CA',
  activity: 'hike',
  startDate: '2026-09-19T05:30',
  // The deployed defaults a deploy deliberately leaves blank — consumers test
  // `startTime` for truthiness and fall back to their own clock, so an in-place
  // edit must not start publishing it.
  startTime: '',
  startSource: '',
  durationDays: 1,
  durationSource: '',
  tripType: '',
  notes: 'kept',
};

async function run() {
  process.stdout.write('\nstarting.mjs: a start write announces itself\n');

  await check('the module publishes the announcement seam', () => {
    const { sb } = build({ startDate: '2020-01-01T06:00' });
    assert.equal(typeof sb.tdAnnounceDraftSaved, 'function',
      'window.tdAnnounceDraftSaved must exist — every start writer calls it');
  });

  await check('the announcement dispatches at:draft_saved with its detail', () => {
    const { sb, events } = build({ startDate: '2020-01-01T06:00' });
    sb.tdAnnounceDraftSaved({ source: 'test' });
    assert.equal(events.length, 1, 'exactly one event dispatched');
    assert.equal(events[0].type, 'at:draft_saved',
      'the event name the Trip Dialer widget + companion hosts already subscribe to');
    assert.deepEqual(events[0].detail, { source: 'test' },
      'callers state WHERE the change came from');
  });

  await check('a past-start repair writes the draft AND announces it', () => {
    const { sb, storage, events } = build({ startDate: '2020-01-01T06:00', startTime: '06:00' });
    // tdFixPastStart applies immediately here: no shared confirm dialog in
    // this context, which is the fallback the source documents.
    sb.tdFixPastStart(null);
    const saved = JSON.parse(storage.getItem('td_shell_designer_draft'));
    assert.equal(saved.startSource, 'now', 'the draft start source is recorded as now');
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(saved.startDate),
      'the draft start date is a fresh local ISO minute (got ' + saved.startDate + ')');
    assert.ok(Number(saved.startDate.slice(0, 4)) >= new Date().getFullYear() - 1,
      'the stored start moved forward off the 2020 value');
    const announced = events.filter((e) => e && e.type === 'at:draft_saved');
    assert.equal(announced.length, 1,
      'the writer announced exactly one draft save (got ' + announced.length + ')');
    assert.equal(announced[0].detail && announced[0].detail.source, 'fix-start',
      'the announcement names the fix-start source');
  });

  process.stdout.write('\ntdApplyStartISO: an applied start reaches the DEPLOYED trip\n');

  await check('the deployed draft seam is published by wiring.mjs', () => {
    const { sb } = buildApply({ ...DEPLOYED }, DEPLOYED);
    assert.equal(typeof sb.tdPatchDeployedDraft, 'function',
      'wiring.mjs owns the non-deploy write to the shared draft blob');
  });

  await check('applying an ISO rewrites the deployed start and announces it', () => {
    const state = { ...DEPLOYED };
    const { sb, storage, events, canvas } = buildApply(state, DEPLOYED);
    sb.tdApplyStartISO(canvas, '2026-09-20T09:43');
    const saved = JSON.parse(storage.getItem('td_shell_designer_draft'));
    assert.equal(saved.startDate, '2026-09-20T09:43',
      'the deployed draft carries the applied start (got ' + saved.startDate + ')');
    assert.equal(state.startDate, '2026-09-20T09:43', 'the live state store agrees');
    const announced = events.filter((e) => e && e.type === 'at:draft_saved');
    assert.equal(announced.length, 1,
      'a same-tab draft write is invisible without the announcement (got ' + announced.length + ')');
    assert.equal(announced[0].detail.source, 'designer-start-window',
      'the announcement names the start-window source');
    assert.equal(announced[0].detail.startDate, '2026-09-20T09:43',
      'the announcement carries the new departure the hosts rehydrate from');
  });

  await check('the patch touches ONLY the fields the apply moved', () => {
    const state = { ...DEPLOYED };
    const { sb, storage, canvas } = buildApply(state, DEPLOYED);
    sb.tdApplyStartISO(canvas, '2026-09-20T09:43');
    const saved = JSON.parse(storage.getItem('td_shell_designer_draft'));
    assert.equal(saved.startTime, '',
      "the deployed default startTime ('' — consumers test it for truthiness) is untouched");
    assert.equal(saved.durationDays, 1,
      'a non-overnight apply does not rewrite the trip length');
    assert.equal(saved.tripType, '', 'the overnight alias is not invented by a day trip');
    assert.equal(saved.notes, 'kept', 'unrelated draft fields survive the patch');
  });

  await check('an UNDEPLOYED trip gets no stub draft', () => {
    const state = { ...DEPLOYED };
    const { sb, storage, events, canvas } = buildApply(state, null);
    sb.tdApplyStartISO(canvas, '2026-09-20T09:43');
    assert.equal(storage.getItem('td_shell_designer_draft'), null,
      'no draft existed, so none is minted — a stub would make every draft '
      + 'reader (Trip Dialer, companion card) believe a trip exists');
    assert.equal(events.filter((e) => e && e.type === 'at:draft_saved').length, 0,
      'nothing was written, so nothing is announced');
    assert.equal(state.startDate, '2026-09-20T09:43',
      'the live state still moves — the next deploy carries it');
  });

  await check('a re-measured overnight length travels with the moved start', () => {
    const overnight = { ...DEPLOYED, durationSource: 'overnight', tripType: 'overnight', durationDays: 0.55 };
    const state = { ...overnight };
    const { sb, storage, canvas } = buildApply(state, overnight);
    // The overnight rule re-measures the stored fraction when the start moves
    // (tdOvernightDays), so the patched length must be the RE-MEASURED one.
    let remeasured = null;
    sb.tdOvernightDays = (st) => { remeasured = st.startDate; return 0.42; };
    sb.tdSetDuration = (_c, days) => { state.durationDays = days; };
    sb.tdApplyStartISO(canvas, '2026-09-20T08:00');
    assert.equal(remeasured, '2026-09-20T08:00',
      'the length was re-measured against the NEW start, not the old one');
    const saved = JSON.parse(storage.getItem('td_shell_designer_draft'));
    assert.equal(saved.durationDays, 0.42,
      'the deployed draft keeps the re-measured fractional length (got ' + saved.durationDays + ')');
    assert.equal(saved.tripType, 'overnight',
      'the alias the app-wide overnight readers switch on rides along');
  });

  await check('the seam refuses a malformed draft rather than overwriting it', () => {
    const { sb, storage } = buildApply({ ...DEPLOYED }, DEPLOYED);
    storage.setItem('td_shell_designer_draft', '{not json');
    const ok = sb.tdPatchDeployedDraft({ startDate: '2026-09-20T09:43' });
    assert.equal(ok, false, 'a draft that will not parse is not replaced');
    assert.equal(storage.getItem('td_shell_designer_draft'), '{not json',
      'the unreadable draft is left exactly as it was');
  });

  process.stdout.write('\n' + passed + ' passed, ' + failures.length + ' failed\n');
  if (failures.length) {
    failures.forEach((f) => process.stdout.write('  - ' + f + '\n'));
    process.exitCode = 1;
  }
}

run();
