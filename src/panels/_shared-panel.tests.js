'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Load the REAL _shared-panel.mjs into a sandbox window and return the
// sandbox window (window._sharedPanel + window.globalRightInspector).
// The file is a GAS-style <script>-wrapped include, so strip the HTML
// wrapper before evaluating.
// The ONE distance resolver (js/trip-distance.mjs) is run into the sandbox BEFORE
// the module under test, because these files reach it through its frozen bridge
// rather than an import (PR-SEP-91). Without it every call site answers the
// caller's fallback and the suite measures "every trip is 0 km" rather than the
// behaviour it means to pin. PR-SEP-15 / D26.
function loadTripDistance(sandbox) {
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', '..', 'js', 'trip-distance.mjs'), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
  vm.runInContext(src, sandbox, { filename: 'trip-distance.mjs' });
}

function loadSharedPanel() {
  const src = fs.readFileSync(path.join(__dirname, '_shared-panel.mjs'), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?script>/g, '');
  const document = {
    createElement: () => ({ classList: { add() {}, remove() {} }, setAttribute() {}, addEventListener() {} }),
    addEventListener: () => {},
    querySelector: () => null,
    head: { appendChild: () => {} },
  };
  // A REAL in-memory store, not a no-op: the trip→designer handoff is defined by
  // WHAT IT WRITES (the designer draft the next mount hydrates), and a
  // swallowing setItem would let a handoff that writes nothing pass.
  const backing = {};
  const localStorage = {
    getItem: (k) => (k in backing ? backing[k] : null),
    setItem: (k, v) => { backing[k] = String(v); },
    removeItem: (k) => { delete backing[k]; },
  };
  const window = { document, localStorage, navigator: {} };
  const sandbox = {
    window, document, navigator: {}, localStorage,
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  };
  vm.createContext(sandbox);
  sandbox.globalThis = sandbox;
  loadTripDistance(sandbox);
  // The coordinate-pair parser's ONE owner (js/route-ui-helpers.mjs), reached
  // through its classic-consumer bridge. Without it a "lat,lon" label cannot be
  // read out as a position, and the seed silently loses every located end.
  const routeHelpersSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8')
    .replace(/^\s*export\s+/gm, '');
  vm.runInContext(routeHelpersSrc, sandbox, { filename: 'route-ui-helpers.mjs' });
  vm.runInContext(src, sandbox);
  window.__ls = backing;
  return window;
}

const win = loadSharedPanel();
const S = win._sharedPanel;

// Replan button fake — assigned inside the openTripDetail block below,
// consumed by the replan block after it. The calendar button fake follows the
// same shape for the same reason (its handler is invoked from the next block).
let fakeReplanBtn = null;
let fakeCalBtn = null;

// ─── buildTripDetailHtml: single source of truth for trip details ─────
// Renders ONLY the fields present on the trip object — no dummy data, no
// hardcoded "Thru-hike completed..." filler, no fake 12-hour duration.

{
  const fullTrip = {
    name: 'North Peak Ascent',
    activity: 'hiking',
    locationName: 'Banff National Park',
    km: 12.5,
    elevationGain: 620,
    durationHrs: 5.5,
    baseWeight: 6.2,
    crew: ['Ana', 'Bea'],
    notes: 'Clear ridge line. Started at 6am.',
    endTs: 1754000000000,
  };
  const html = S.buildTripDetailHtml(fullTrip);
  assert.ok(html && html.length > 0, 'buildTripDetailHtml returns HTML for a real trip');
  assert.ok(html.includes('North Peak Ascent'), 'trip name renders');
  assert.ok(html.includes('13 km'), 'distance renders (rounded 12.5)');
  assert.ok(html.includes('620 m'), 'elevation renders');
  assert.ok(html.includes('6 hrs'), 'duration renders (rounded 5.5)');
  assert.ok(html.includes('6.2 kg'), 'base weight renders');
  assert.ok(html.includes('Ana, Bea'), 'crew list renders');
  assert.ok(html.includes('Clear ridge line'), 'real notes render');
  assert.ok(html.includes('Banff National Park'), 'location renders');
  assert.ok(!html.includes('Thru-hike completed with dialed ultralight gear system'),
    'NO hardcoded dummy notes text');
  assert.ok(!html.includes('|| 12'), 'no fabricated fallback duration');
}

{
  const sparseTrip = { name: 'Quick Loop', km: 8 };
  const html = S.buildTripDetailHtml(sparseTrip);
  assert.ok(html.includes('Quick Loop'), 'sparse trip renders its name');
  assert.ok(html.includes('8 km'), 'sparse trip renders its single stat');
  assert.ok(!html.includes('Elevation Gain') && !html.includes('Duration') && !html.includes('Base Weight'),
    'absent stats are omitted, not zero-filled');
  assert.ok(!html.includes('thru-hike') && !html.includes('Thru-hike'), 'no filler notes for sparse trips');
  assert.ok(!html.includes('12 hours'), 'no fake duration');
  assert.ok(!html.includes('0 km'), 'distance is not zero-filled when absent');
}

assert.strictEqual(S.buildTripDetailHtml(null), '', 'missing trip → empty string');
assert.strictEqual(S.buildTripDetailHtml(undefined), '', 'undefined trip → empty string');
assert.strictEqual(S.buildTripDetailHtml('not a trip'), '', 'non-object trip → empty string');

// ─── coords-only trip (bug report): name + location normalization ─────
// A trip archived with raw coordinates as its title and NO locationName
// must render the activity as the name and the formatted 2-decimal coords
// as the location — never the raw "38.9840,-3.9298" string, never an
// empty location line.
{
  const coordsTrip = {
    title: '38.9840,-3.9298',
    origin: '38.9840,-3.9298',
    activity: 'hike',
    km: 12,
  };
  assert.strictEqual(S.tripDisplayName(coordsTrip), 'hike',
    'coords-only trip: display name prefers the activity label');
  assert.strictEqual(S.tripLocationLabel(coordsTrip), '38.98, -3.93',
    'coords-only trip: location falls back to formatted 2-decimal coords');
  const html = S.buildTripDetailHtml(coordsTrip);
  assert.ok(html.includes('hike'), 'Trip Details name renders the activity label');
  assert.ok(html.includes('38.98, -3.93'), 'Trip Details shows the formatted coords as the location');
  assert.ok(!html.includes('38.9840,-3.9298'), 'Trip Details never leaks raw 4-decimal coords');

  const noActivity = { title: '38.9840,-3.9298', km: 4 };
  assert.strictEqual(S.tripDisplayName(noActivity), '38.98, -3.93',
    'no activity: display name is the formatted coords');
  assert.strictEqual(S.tripLocationLabel(noActivity), '38.98, -3.93',
    'no activity: location is the formatted coords');

  // Named trips are untouched.
  assert.strictEqual(S.tripDisplayName({ name: 'Alpine Traverse', locationName: 'Alps' }), 'Alpine Traverse',
    'named trip name unchanged');
  assert.strictEqual(S.tripLocationLabel({ name: 'Alpine Traverse', locationName: 'Alps' }), 'Alps',
    'named trip location unchanged');
  assert.strictEqual(S.tripLocationLabel({ title: 'Somewhere' }), '',
    'non-coords, no-location trip stays empty (no fabricated location)');
}

// ─── buildHeroBanner: bodyExtra renders inside .hero-body ──
// The Celestial hero's day stepper lives between the subtitle and the stats; a
// sibling block would lose the title column's alignment. The hero owns the slot
// so a panel does not have to hand-roll a second hero to hold a control.
{
  const html = S.buildHeroBanner({
    classPrefix: 'cel',
    title: 'Celestial Outlook',
    subtitle: 'Upcoming events',
    bodyExtra: '<span class="cel-day-nav">nav</span>',
    stats: [{ value: 3, label: 'Events' }]
  });
  assert.ok(html.indexOf('<div class="cel-hero-extra"><span class="cel-day-nav">nav</span></div>') !== -1,
    'bodyExtra renders in its own slot');
  const bodyStart = html.indexOf('<div class="cel-hero-body">');
  const bodyEnd = html.indexOf('</div>', html.indexOf('</div>', bodyStart) + 6);
  assert.ok(html.indexOf('cel-hero-extra') > bodyStart && html.indexOf('cel-hero-extra') < html.indexOf('cel-hero-stats'),
    'bodyExtra sits inside .hero-body, after the subtitle and before the stats');
  assert.ok(bodyEnd > bodyStart, 'hero body markup stays balanced');
}

// ─── buildHeroBanner: informational stats carry the hero-stat pill class ──
// User request: the "Next main event" stat rendered as a bare <span> and
// looked detached from the pill row. Both clickable (filter) and plain
// (informational) stats must share the {prefix}hero-stat class; only the
// clickable ones add data-filter and render as <button>.
{
  const html = S.buildHeroBanner({
    classPrefix: 'cel',
    title: 'Test',
    stats: [
      { value: 3, label: 'Events', icon: '🌌', filter: 'all' },
      { value: '47m', label: 'Next main event', icon: '⭐' },
      { value: 2, label: 'Showers', icon: '🌠', warning: true, filter: 'meteor' }
    ]
  });
  assert.ok(html.includes('<button type="button" class="cel-hero-stat" data-filter="all">'),
    'filtered stat renders as a clickable cel-hero-stat button');
  assert.ok(html.includes('<span class="cel-hero-stat">⭐ <strong>47m</strong> Next main event</span>'),
    'informational stat is wrapped in the cel-hero-stat pill class (no bare <span>)');
  assert.ok(html.includes('<strong class="cel-hero-warning">2</strong>'),
    'warning accent class survives on the filter stat');
  assert.ok(!/<span(?! class=")/.test(html.replace(/<span class="cel-hero-stat">/g, '')),
    'no bare unstyled <span> remains among hero stats');
}

// ─── openTripDetail: routes through globalRightInspector.openSubPanel ──
{

  const captured = {};
  const fakeBtn = { addEventListener(type, fn) { this._fn = fn; } };
  fakeReplanBtn = { addEventListener(type, fn) { this._fn = fn; } };
  fakeCalBtn = { addEventListener(type, fn) { this._fn = fn; } };
  const fakeOverlay = {
    querySelector(sel) {
      if (sel === '.trip-detail-share') return fakeBtn;
      if (sel === '.trip-detail-replan') return fakeReplanBtn;
      if (sel === '.trip-detail-calendar') return fakeCalBtn;
      return null;
    },
  };
  const inspector = {
    openSubPanel(panelId, opts) { captured.panelId = panelId; captured.opts = opts; return fakeOverlay; },
  };
  win.globalRightInspector = inspector;
  S.openTripDetail({ name: 'Lake Loop', locationName: 'Lakes', km: 6 });
  assert.strictEqual(captured.panelId, 'trip-detail', 'opens the trip-detail subpanel id');
  assert.strictEqual(captured.opts.title, 'Lake Loop', 'subpanel title is the trip name');
  assert.ok(captured.opts.props.html.includes('Lake Loop'), 'subpanel body carries the shared trip-detail HTML');
  var actionsHtml = String(captured.opts.footerActions || captured.opts.props.html || '');
  assert.ok(actionsHtml.includes('trip-detail-share'), 'subpanel actions include the Share action');
  assert.strictEqual(typeof fakeBtn._fn, 'function', 'Share button gets a click handler');
  assert.ok(actionsHtml.includes('trip-detail-replan'), 'subpanel actions include the Replan action');
  assert.strictEqual(typeof fakeReplanBtn._fn, 'function', 'Replan button gets a click handler');
  // Calendar button: same subpanel, one OWNER for the event shape (the button
  // must exist and be wired, or the trip-detail surface has no export at all).
  assert.ok(actionsHtml.includes('trip-detail-calendar'),
    'subpanel actions include the Add-to-calendar action');
  assert.strictEqual(typeof fakeCalBtn._fn, 'function', 'Add-to-calendar button gets a click handler');
  assert.ok(actionsHtml.includes('data-trip-detail-more'), 'subpanel actions include the more-actions button');
}

// ─── Add to calendar: routes through js/trip-calendar.mjs, and refuses ──
// The handler is invoked through the fake calendar button wired above. The
// assertions are on the CONTRACT the wiring must honour (one owner for the
// event shape; never invent a date), not on the ICS text itself — that is
// js/trip-calendar.tests.js's job.
{
  const calls = [];
  const toasts = [];
  win.TripCalendar = {
    canExport: (trip) => !!(trip && trip.startDate),
    addToCalendar: (trip) => { calls.push(trip); return 'google'; },
  };
  win.globalShowToast = (msg) => { toasts.push(msg); };

  // The handler closes over the trip openTripDetail was called with (the
  // button is per-subpanel, exactly like Share/Replan). The trip opened above
  // states no startDate, so the module correctly REFUSES it — re-open the
  // subpanel with a dated trip so the success path can be reached.
  // The trip opened above states no startDate, and the module refuses it —
  // that refusal is the honesty rule, so pin it before re-opening with a date.
  calls.length = 0; toasts.length = 0;
  fakeCalBtn._fn();
  assert.strictEqual(calls.length, 0, 'a trip with no start date is NOT exported');
  assert.ok(toasts.some((m) => /start date/i.test(m)),
    'it names the missing start date rather than exporting a guess');
  calls.length = 0; toasts.length = 0;

  let datedBtn = null;
  win.globalRightInspector = {
    openSubPanel: () => ({
      querySelector(sel) {
        if (sel === '.trip-detail-calendar') return datedBtn = { addEventListener(t, f) { this._fn = f; } };
        return null;
      },
    }),
  };
  S.openTripDetail({ name: 'Ronda Traverse', startDate: '2026-08-23', durationDays: 3 });
  assert.strictEqual(typeof datedBtn._fn, 'function', 'the dated trip gets its own calendar handler');
  datedBtn._fn();
  assert.strictEqual(calls.length, 1, 'the click reaches window.TripCalendar.addToCalendar');
  assert.strictEqual(calls[0].startDate, '2026-08-23',
    'the trip itself is handed over — the module owns the date shape, not the button');
  assert.ok(toasts.some((m) => /calendar/i.test(m)), 'the user is told the calendar is opening');

  // A trip with no start must say so rather than export a made-up date.
  calls.length = 0; toasts.length = 0;
  win.TripCalendar.canExport = () => false;
  datedBtn._fn();
  assert.strictEqual(calls.length, 0, 'a trip with no readable start is NOT exported');
  assert.ok(toasts.some((m) => /start date/i.test(m)), 'it explains the start date is what is missing');

  // The module absent (partial boot) reports failure instead of throwing.
  toasts.length = 0;
  delete win.TripCalendar;
  datedBtn._fn();
  assert.ok(toasts.some((m) => /could not/i.test(m)), 'a missing module is reported, not swallowed');
  assert.ok(toasts.every((m) => !/error/i.test(m) || /could not/i.test(m)), 'no crash surfaced as a silent success');
}

// ─── tripDesignerSeed: a trip record → the designer draft it restores ──
// The DRAFT is the contract (tdHydrateInspirationDraft reads it), so the shape
// is asserted here rather than through whatever call site happens to run first.
{
  assert.strictEqual(typeof S.tripDesignerSeed, 'function', 'tripDesignerSeed is exported (one builder, no per-surface copy)');
  assert.strictEqual(typeof S.planTripFromRecord, 'function', 'planTripFromRecord is exported (one handoff)');
  // (Object.keys, not deepStrictEqual: the seed comes from the VM realm, whose
  // Object prototype is not this one.)
  assert.strictEqual(Object.keys(S.tripDesignerSeed(null)).length, 0, 'no record → no seed');

  // A LIVE designer draft: WHERE label + position per end, WHAT, WHEN, distance.
  const live = S.tripDesignerSeed({
    origin: 'Malagon', originName: 'Malagon', originLat: 39.05, originLon: -3.85,
    destination: 'Madrid', destinationName: 'Madrid', destinationLat: 40.42, destinationLon: -3.7,
    activity: 'Hiking', durationDays: 3, estimatedDistance: 42.5, tripName: 'Old Ridge', routeId: 'r-1',
    startDate: '2026-04-01', notes: 'Pack light',
  });
  assert.strictEqual(live.origin, 'Malagon', 'origin label');
  assert.strictEqual(live.originLat, 39.05, 'origin position rides with the label');
  assert.strictEqual(live.destination, 'Madrid', 'destination label');
  assert.strictEqual(live.destinationLon, -3.7, 'destination position');
  assert.strictEqual(live.activity, 'Hiking', 'activity (the hydrator maps display names and ids)');
  assert.strictEqual(live.durationDays, 3, 'length');
  assert.strictEqual(live.estimatedDistance, 42.5, 'distance (the resolver reads estimatedDistance)');
  assert.strictEqual(live.tripName, 'Old Ridge', 'the trip/event name is carried so starting can prefill it');
  assert.strictEqual(live.tripNameAuto, false,
    'a carried event name is user-owned, never the designer\u2019s derived placeholder');
  assert.strictEqual(live.routeId, undefined, 'the route is NOT carried — Saved Routes owns that association');
  assert.strictEqual(live.startDate, '2026-04-01', 'start date is carried so starting can prefill it');
  assert.strictEqual(live.notes, 'Pack light', 'description/notes are carried so starting can prefill them');

  // An ARCHIVED entry: the same facts at the top level / inside missionParams.
  const archived = S.tripDesignerSeed({
    title: 'Chamonix Traverse', locationName: 'Chamonix', locationLat: 45.92, locationLon: 6.87,
    activity: 'Hike', durationHrs: 30, km: 21, missionParams: { originLat: 45.92, originLon: 6.87 },
  });
  assert.strictEqual(archived.origin, 'Chamonix', 'an archived entry seeds its locationName');
  assert.strictEqual(archived.originLat, 45.92, '…and the position the planner inputs carry');
  assert.strictEqual(archived.activity, 'Hike', 'archived activity');
  assert.strictEqual(archived.durationDays, 1, 'hours round onto the designer\'s whole-day grid (30 hrs → 1 day)');
  assert.strictEqual(archived.estimatedDistance, 21, 'the canonical distance resolver owns the alias family');

  // A record whose place is stored as a raw pair: the pair IS the position.
  const paired = S.tripDesignerSeed({ origin: '39.05,-3.85', destination: '38.98, -3.93' });
  assert.strictEqual(paired.originLat, 39.05, 'a "lat,lon" label is read out as the position');
  assert.strictEqual(paired.destinationLon, -3.93, '…for both ends');

  // A short day hike must not become "0 days".
  const shortHike = S.tripDesignerSeed({ activity: 'Run', durationHrs: 5.5 });
  assert.strictEqual(shortHike.durationDays, 1, 'a 5.5-hour trip plans as one day, never zero');
  assert.strictEqual(shortHike.estimatedDistance, undefined, 'no distance is invented');
}

// ─── Replan: seeds the DESIGNER DRAFT + unlocks + opens the designer ──
// The handler is invoked through the fake Replan button wired in the
// openTripDetail block above. Synchronous effects are asserted here; the
// designer mount happens in a 50ms deferral inside _tripDetailReplan
// (mirroring the HistoryPanel CTA), so it is asserted in a timer at the
// end of the file to keep this test script synchronous.
let replanMounted = null;
let replanMounts = 0;
const replanCanvas = { tagName: 'DIV' };
{
  const ls = win.__ls;
  const prefWrites = [];
  const cleared = [];
  const fakePm = {
    KEYS: { MISSION_PARAMS: 'last_mission_params' },
    set(k, v) { prefWrites.push([k, v]); },
    clearMissionContext() { cleared.push('cleared'); },
  };
  const closed = { n: 0 };
  let mode = null;
  // The real ShellMode.set returns TRUE only when the mode actually changed —
  // and a change is what mounts the designer (its own onChange subscriber), so
  // the fake has to model the return value to reproduce either path.
  let modeChanges = false;
  const toastMsg = [];
  win.globalPreferenceManager = fakePm;
  win.globalRightInspector = { close() { closed.n++; } };
  win.globalShellMode = { set(m) { mode = m; return modeChanges; } };
  win.globalMountTripDesignerView = (c) => { replanMounted = c; replanMounts++; };
  win.globalShowToast = (m) => { toastMsg.push(m); };
  // Mutate the shared sandbox document (replacing win.document would not
  // change the VM's `document` binding).
  win.document.getElementById = () => replanCanvas;
  const draftSeed = () => (ls['td_shell_designer_draft'] ? JSON.parse(ls['td_shell_designer_draft']) : {});

  // Open a detail view for an archived trip that carries the original
  // planner inputs, then invoke its Replan handler.
  const archivedTrip = {
    title: 'Chamonix Traverse',
    locationName: 'Chamonix',
    missionParams: {
      cityInput: 'Chamonix', originLat: 45.92, originLon: 6.87, activity: 'Hike', durationDays: 3,
      sleepMode: 'ultralight', dogComing: false, ulTarget: 5.0,
    },
  };
  const captured2 = {};
  const replanBtn2 = { addEventListener(type, fn) { this._fn = fn; } };
  const overlay2 = {
    querySelector(sel) { return sel === '.trip-detail-share' ? { addEventListener() {} } : (sel === '.trip-detail-replan' ? replanBtn2 : null); },
  };
  win.globalRightInspector.openSubPanel = (panelId, opts) => { captured2.panelId = panelId; return overlay2; };
  S.openTripDetail(archivedTrip);
  replanBtn2._fn();

  // THE regression: Replan hands the designer the SEED (the seam the next mount
  // hydrates) and raises the prefill flag. It used to write last_mission_params,
  // which no live surface reads — so the designer opened blank for this trip.
  //
  // And the seed travels IN MEMORY (user report): writing it to
  // `td_shell_designer_draft` made the hand-off read as a CREATED trip to every
  // reader, so a user who abandoned the designer left a phantom trip behind —
  // offered for resume and fed to panels. That key now holds created trips only
  // (the marker contract in js/views/trip-designer/draft.mjs).
  const seed = win.__tdInspirationDraft;
  assert.strictEqual(prefWrites.length, 0,
    'replan no longer writes last_mission_params (the retired planner input store)');
  assert.strictEqual(ls['td_shell_designer_draft'], undefined,
    'the shared trip key is left UNWRITTEN — a prefill is not a created trip');
  assert.ok(seed && typeof seed === 'object',
    'the prefill flag carries the seed itself, so the mount can hydrate it (got ' + JSON.stringify(seed) + ')');
  assert.strictEqual(seed.origin, 'Chamonix', 'the seed carries the trip\'s place');
  assert.strictEqual(seed.originLat, 45.92, '…with its position');
  assert.strictEqual(seed.activity, 'Hike', 'the seed carries the activity');
  assert.strictEqual(seed.durationDays, 3, 'the seed carries the length');
  assert.strictEqual(seed.startDate, undefined, 'a replan is scheduled for the user\'s next window, not last spring');

  // Second scenario: a mode FLIP (dashboard → designing). The designer's own
  // change subscriber mounts it with the flag pending, and a second mount from
  // this handoff would be a fresh one — the flag is already consumed, so it
  // would paint a blank form over the prefill. It must schedule NONE.
  modeChanges = true;

  // Fallback path: archived entries WITHOUT missionParams derive the seed from
  // the flat archived fields (locationName, activity, durationHrs).
  win.__tdInspirationDraft = false;
  const legacyTrip = { title: 'Old Loop', locationName: 'Peaks', activity: 'Run', startTs: 1700000000000, durationHrs: 5.5 };
  const replanBtn3 = { addEventListener(type, fn) { this._fn = fn; } };
  const overlay3 = {
    querySelector(sel) { return sel === '.trip-detail-share' ? { addEventListener() {} } : (sel === '.trip-detail-replan' ? replanBtn3 : null); },
  };
  win.globalRightInspector.openSubPanel = (panelId, opts) => overlay3;
  S.openTripDetail(legacyTrip);
  replanBtn3._fn();
  const legacySeed = win.__tdInspirationDraft;
  assert.ok(legacySeed && typeof legacySeed === 'object',
    'the fallback path hands the seed over in memory too (got ' + JSON.stringify(legacySeed) + ')');
  assert.strictEqual(legacySeed.origin, 'Peaks', 'fallback seed derives the place from locationName');
  assert.strictEqual(legacySeed.activity, 'Run', 'fallback seed keeps the archived activity');
  assert.strictEqual(legacySeed.durationDays, 1, 'the archived hours still become a plan length');
  assert.strictEqual(ls['td_shell_designer_draft'], undefined,
    'and the fallback path writes no trip key either');

  assert.ok(cleared.length >= 1, 'replan unlocks the current mission via clearMissionContext');
  assert.ok(closed.n >= 1, 'replan closes the inspector');
  assert.strictEqual(mode, 'designing', 'replan opens the Trip Designer (designing mode)');
  assert.ok(toastMsg.length >= 1, 'replan confirms with a toast');
  delete win.globalPreferenceManager;
  delete win.globalRightInspector;
  delete win.globalShellMode;
  // globalMountTripDesignerView is intentionally NOT deleted: the replan
  // handler's 50ms mount deferral fires after this block, and the timer
  // reads it at fire time.
  delete win.globalShowToast;
  // document.getElementById intentionally left returning replanCanvas:
  // the handler's 50ms mount deferral runs after this block and needs it.
}

// ─── Start trip: the forecast-window gate ───
// The trip-detail button is labelled "Start trip", so it is refused for a trip
// the forecast cannot reach. The rule is ONE number (`START_TRIP_MAX_DAYS`)
// and ONE date reader (`tripStartTooSoonBy`, which shares `_tripDetailTs` with
// the heading), so the boundary is asserted directly: today, +5 allowed, +6
// refused. Both sides are pinned — a gate that never opens is as broken as one
// that never closes.
{
  const MAX = S.START_TRIP_MAX_DAYS;
  assert.strictEqual(MAX, 5, 'the start window is 5 days (how far the forecast reaches)');
  assert.strictEqual(typeof S.tripStartTooSoonBy, 'function',
    'the gate is exported, so no surface keeps a private second copy of the rule');

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  // LOCAL calendar arithmetic (`new Date(y, m, d + n)`), NOT `today + n*86400000`:
  // adding a fixed 24h to a local midnight lands on 23:00/01:00 across a DST
  // boundary, which would make this helper name the wrong DAY — the very
  // off-by-one the gate is being tested for.
  const dayIso = (offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };

  assert.strictEqual(S.tripStartTooSoonBy({ startDate: dayIso(0) }), 0,
    'a trip starting today may start');
  assert.strictEqual(S.tripStartTooSoonBy({ startDate: dayIso(MAX) }), 0,
    'a trip starting exactly ' + MAX + ' days out is INSIDE the window — the boundary is inclusive');
  assert.strictEqual(S.tripStartTooSoonBy({ startDate: dayIso(MAX + 1) }), MAX + 1,
    'a trip ' + (MAX + 1) + ' days out is refused, and the refusal says HOW far');
  assert.strictEqual(S.tripStartTooSoonBy({ startDate: dayIso(60) }), 60,
    'a trip two months out is refused too');
  assert.strictEqual(S.tripStartTooSoonBy({ startDate: dayIso(-30) }), 0,
    'an ARCHIVED trip (in the past) is never refused — replanning history is not starting a trip');
  assert.strictEqual(S.tripStartTooSoonBy({ startTs: today + 3 * 86400000 }), 0,
    'the gate reads the same instant fields the detail view labels from, not only startDate');
  assert.strictEqual(S.tripStartTooSoonBy({}), 0,
    'a trip with NO readable date is not blocked — refusing to plan an undated trip would invent a constraint');
}

// ─── Start trip: a refused start says why, in a dialog ───
// A toast a click can outrun states a refusal as a passing notice, so this is a
// MODAL. And a refusal that silently does nothing reads to the user as "it
// started" — so the no-modal path must still say it.
{
  const modals = [];
  const toasts = [];
  win.globalShowSharedModal = (opts) => { modals.push(opts); return {}; };
  win.globalShowToast = (m, k) => { toasts.push([m, k]); };

  const openStartBtn = (trip) => {
    let btn = null;
    win.globalRightInspector = {
      close() {},
      openSubPanel: () => ({
        querySelector: (sel) => (sel === '.trip-detail-replan'
          ? (btn = { addEventListener(t2, f) { this._fn = f; } }) : null),
      }),
    };
    S.openTripDetail(trip);
    btn._fn();
    return btn;
  };

  const far = new Date();
  const farIso = (() => {
    const d = new Date(far.getFullYear(), far.getMonth(), far.getDate() + 30);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  })();

  // ── refused ──
  modals.length = 0; toasts.length = 0;
  let seedBefore = win.__tdInspirationDraft;
  let modeFlips = 0;
  win.globalShellMode = { set() { modeFlips++; return true; } };
  openStartBtn({ name: 'Far Ridge', startDate: farIso });
  assert.strictEqual(modals.length, 1,
    'starting a trip beyond the forecast window opens an ERROR DIALOG, not the designer');
  assert.ok(modals[0].id && modals[0].title,
    'the dialog is identified and titled (it is a dismissible surface, not a bare toast)');
  assert.ok(/\b30\b/.test(modals[0].bodyHtml),
    'the dialog states HOW far out the trip is, so "no" is not a dead end');
  assert.ok(/far|Far/i.test(modals[0].bodyHtml), 'and it names the trip the refusal is about');
  assert.ok(/<script|onclick=|javascript:/i.test(modals[0].bodyHtml) === false,
    'the dialog body carries no inline script or event handler');
  assert.strictEqual(win.__tdInspirationDraft, seedBefore,
    'and NOTHING was handed to the designer — the refusal is a refusal');
  assert.strictEqual(modeFlips, 0,
    'the shell never flips to designing, so a refused start cannot half-open the designer');

  // ── the refusal's STRUCTURE, and the copy split ──
  // Four lines, each with one job: WHO (the name), HOW FAR (the distance +
  // date), the RULE, and WHY-THEN. The distance and the rule used to be one
  // sentence that stated "5 days" twice.
  const gate = (modals[0].bodyHtml.match(/<div class="trip-start-gate">[\s\S]*?<\/div>/) || [''])[0];
  for (const part of ['trip-start-gate-name', 'trip-start-gate-when',
    'trip-start-gate-msg', 'trip-start-gate-foot']) {
    assert.ok(gate.indexOf(part) !== -1, 'the refusal body carries a "' + part + '" line');
  }
  assert.ok(/trip-start-gate-when[^>]*>Starts in 30 days · [A-Z][a-z]{2} \d{1,2}, \d{4}</.test(gate),
    'the distance line states both HOW FAR and the date (got: '
      + (gate.match(/trip-start-gate-when[^>]*>([^<]*)</) || [])[1] + ')');
  const whole = gate.replace(/<[^>]+>/g, ' ');
  assert.strictEqual((whole.match(/5 days/g) || []).length, 1,
    '"5 days" appears ONCE in the whole dialog — the rule is stated once, not twice in two sentences');
  assert.ok(!/\s[·•]\s*$/.test(whole.trim()),
    'and no dangling separator is left at the end of the distance line');
  // The CSS is not optional decoration: these classes have no other owner, so an
  // unstyled render is what a missing stylesheet would produce.
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles', 'styles', '_panel-primitives.css'), 'utf8');
  for (const part of ['trip-start-gate', 'trip-start-gate-name', 'trip-start-gate-when',
    'trip-start-gate-msg', 'trip-start-gate-foot']) {
    assert.ok(new RegExp('\\.' + part + '\\s*\\{').test(css),
      'the "' + part + '" class has rules in _panel-primitives.css (the sheet that owns this markup)');
  }
  assert.ok(/\.trip-start-gate \{[^}]*var\(--warning/.test(css),
    'the gate is toned with --warning, not --critical: nothing failed, the forecast just has not reached that far');

  // ── allowed: inside the window still reaches the designer ──
  modals.length = 0; toasts.length = 0;
  const soon = new Date();
  const soonIso = (() => {
    const d = new Date(soon.getFullYear(), soon.getMonth(), soon.getDate() + 2);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  })();
  const allowedBtn = openStartBtn({ name: 'Near Ridge', startDate: soonIso });
  assert.ok(typeof allowedBtn._fn === 'function', 'a trip inside the window still gets its handler');
  assert.strictEqual(modals.length, 0, 'and is NOT refused — no dialog for a startable trip');

  // ── no modal helper: the refusal must still be stated ──
  delete win.globalShowSharedModal;
  toasts.length = 0;
  openStartBtn({ name: 'Far Ridge', startDate: farIso });
  assert.ok(toasts.length >= 1 && /error/i.test(String(toasts[toasts.length - 1][1])),
    'with no shared modal available the refusal falls back to an ERROR toast rather than vanishing');
  assert.ok(toasts.length >= 1 && /\b30\b/.test(String(toasts[toasts.length - 1][0])),
    'and the fallback still states how far out the trip is');
  delete win.globalRightInspector;
}

// ─── The trip-detail action labels ───
// "Add to calendar" became "Add to Google calendar" (the seam opens the Google
// page) and "Replan Trip" became "Start trip"/"Start similar trip" depending on
// trip timing. Pinned because a label is invisible in a diff and a reverted
// translation is silent.
{
  const labels = {};
  win.globalRightInspector = {
    close() {},
    openSubPanel: (id, opts) => { labels.opts = opts; labels.html = String(opts.props.html || '') + String(opts.footerActions || ''); return { querySelector: () => null }; },
  };
  S.openTripDetail({ name: 'Label Check', startDate: '2026-08-23' });
  delete win.globalRightInspector;
  assert.ok(/START SIMILAR TRIP/.test(labels.html),
    'the trip-detail primary action is labelled "START SIMILAR TRIP" for a past event');
  assert.ok(/Add to Google Calendar/.test(labels.html),
    'the calendar action names Google, which is where the export actually goes');
  assert.ok(!/>\s*Replan Trip\s*</.test(labels.html),
    'and the old "Replan Trip" label is gone from the rendered button');
  assert.ok(!/📅 Add to calendar/.test(labels.html),
    'the old "Add to calendar" label is gone too (the export goes to Google)');
  // The HOOK keeps its original spelling deliberately — it is what the
  // stylesheet and the e2e suite bind to.
  assert.ok(/data-trip-detail-replan="1"/.test(labels.html) && /trip-detail-replan"/.test(labels.html),
    'the data hook and class keep their original spelling so the CSS + e2e selectors do not break');
  assert.ok(labels.opts && labels.opts.footerActions && /data-trip-detail-more/.test(labels.opts.footerActions),
    'calendar/share actions live in the footer overflow menu');

  const futureLabels = {};
  const future = new Date();
  const futureIso = (() => {
    const d = new Date(future.getFullYear(), future.getMonth(), future.getDate() + 2);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  })();
  win.globalRightInspector = {
    close() {},
    openSubPanel: (id, opts) => { futureLabels.html = String(opts.props.html || '') + String(opts.footerActions || ''); return { querySelector: () => null }; },
  };
  S.openTripDetail({ name: 'Future Label Check', startDate: futureIso });
  delete win.globalRightInspector;
  assert.ok(/Start trip/.test(futureLabels.html) && !/START SIMILAR TRIP/.test(futureLabels.html),
    'the trip-detail primary action is labelled "Start trip" for a future/current non-past event');
}

// ─── Start trip: the event's DATE, the clock's TIME ───
// User request: pressing Start trip on a calendar event starts it NOW on the
// day the event was planned for. It must not re-schedule the trip to today, and
// it must not ignore the clock either.
{
  const before = new Date();
  S.planTripFromRecord({ name: 'Race day', startDate: '2026-12-12', durationDays: 1 }, { startAtNow: true });
  const seeded = win.__tdInspirationDraft;
  assert.ok(seeded && typeof seeded === 'object', 'the handoff raises the prefill flag');
  assert.ok(/^2026-12-12T\d{2}:\d{2}$/.test(String(seeded.startDate)),
    'the start keeps the event DATE and takes a clock time (got ' + seeded.startDate + ')');
  assert.strictEqual(String(seeded.startDate).slice(0, 10), '2026-12-12',
    'the calendar date is the one the event carries, not today');
  assert.strictEqual(String(seeded.startDate).slice(11), seeded.startTime,
    'startTime names the time that startDate carries (one clock, two fields)');
  assert.strictEqual(seeded.startSource, 'now', 'and the provenance says the start is now');
  const hh = String(before.getHours()).padStart(2, '0');
  assert.strictEqual(String(seeded.startDate).slice(0, 13), '2026-12-12T' + hh,
    'the hour is the current hour (got ' + seeded.startDate + ')');
  win.__tdInspirationDraft = false;

  // Scoped: a caller that is not starting a trip now (the journal's "Plan
  // similar trip") keeps the record's date untouched.
  S.planTripFromRecord({ name: 'Old loop', startDate: '2026-04-01' });
  assert.strictEqual(win.__tdInspirationDraft.startDate, '2026-04-01',
    'without the start-now flag the seed keeps its stored start (got ' + win.__tdInspirationDraft.startDate + ')');
  assert.strictEqual(win.__tdInspirationDraft.startTime, undefined,
    'and no clock time is invented for it');
  win.__tdInspirationDraft = false;
}
// User report: the Hydration & Nutrition planner's "Open full planner" did
// nothing. Its body is rebuilt on every refresh (`root.innerHTML = …`), which
// discarded the button the one-shot listener was attached to. The seam now
// delegates from the SLOT, so a brand-new button node works exactly as the
// first one did.
let afterToggleCalls = 0;
{
  const sheet = {
    classes: new Set(),
    classList: { add(c) { sheet.classes.add(c); }, contains(c) { return sheet.classes.has(c); } },
  };
  const listeners = [];
  const slot = {
    closest(sel) { return sel === '.rail-sheet-wrapper' ? sheet : null; },
    addEventListener(type, fn) { listeners.push({ type, fn }); },
    // The CTA is not in the DOM yet at wiring time — delegation must not need it.
    querySelector() { return null; },
  };
  S.wireOpenFullBtn(slot, 'hnp-open-full', function () { afterToggleCalls++; });
  assert.strictEqual(listeners.length, 1, 'the CTA is wired by delegation, not to a node that a repaint destroys');

  const clickOn = (id) => listeners[0].fn({
    target: { closest: (sel) => (sel === '.panel-open-full-btn' && id ? { id } : null) },
  });
  assert.ok(!sheet.classes.has('fullscreen'), 'nothing is expanded before the click');
  clickOn('hnp-open-full');
  assert.ok(sheet.classes.has('fullscreen'), 'the click expands the enclosing sheet');

  // THE regression: the panel repaints and the button is a new node.
  sheet.classes.clear();
  clickOn('hnp-open-full');
  assert.ok(sheet.classes.has('fullscreen'), 'a repainted (re-created) button is still wired');

  // Re-wiring on every mount must not stack listeners.
  S.wireOpenFullBtn(slot, 'hnp-open-full');
  S.wireOpenFullBtn(slot, 'hnp-open-full');
  assert.strictEqual(listeners.length, 1, 'one delegated listener per slot, however often it is wired');

  // A CTA this slot never wired (a previous panel's leftover) is not answered.
  sheet.classes.clear();
  clickOn('some-other-panel-cta');
  assert.ok(!sheet.classes.has('fullscreen'), 'a CTA from another panel is not answered by this slot');

  // The fallback: a slot mounted OUTSIDE a .rail-sheet-wrapper (a pre-rendered
  // panel, a modal, an inline context) — slotEl.closest() finds nothing, so
  // the handler resolves the active sheet from the sandbox document instead.
  // Without this the CTA silently no-ops and "Open full planner" does nothing.
  const docSheet = { classes: new Set(), classList: { add(c) { docSheet.classes.add(c); }, contains(c) { return docSheet.classes.has(c); } } };
  const docSlot = {
    closest() { return null; },
    addEventListener(type, fn) { docListeners.push({ type, fn }); },
    querySelector() { return null; },
  };
  const docListeners = [];
  S.wireOpenFullBtn(docSlot, 'hnp-open-full');
  assert.strictEqual(docListeners.length, 1, 'the fallback slot also wires one delegated listener');
  const docClick = (id) => docListeners[0].fn({
    target: { closest: (sel) => (sel === '.panel-open-full-btn' && id ? { id } : null) },
  });
  // The handler resolves the wrapper through the sandbox document when
  // slotEl.closest() comes up empty — point it at our sheet.
  const realQuery = win.document.querySelector.bind(win.document);
  win.document.querySelector = (sel) => (sel === '.rail-sheet-wrapper' ? docSheet : realQuery(sel));
  try {
    docClick('hnp-open-full');
    assert.ok(docSheet.classes.has('fullscreen'), 'a slot outside the wrapper still expands the active sheet via the document fallback');
    docSheet.classes.clear();
    docClick('some-other-panel-cta');
    assert.ok(!docSheet.classes.has('fullscreen'), 'the fallback still rejects CTAs this slot did not wire');
  } finally {
    win.document.querySelector = realQuery;
  }
}

setTimeout(function () {
  assert.strictEqual(replanMounted, replanCanvas,
    'replan mounts the Trip Designer itself when the mode did not change (nothing else would)');
  assert.strictEqual(replanMounts, 1,
    'on a mode flip the shell already mounts the designer — replan must not mount a second (blank) one');
}, 90);

setTimeout(function () {
  assert.strictEqual(afterToggleCalls, 2, 'the afterToggle hook still fires per accepted click (350ms after the expansion)');
  console.log('Shared trip-detail builder tests passed');
}, 500);

// ─── keepScroll: a repaint must not move the reader ─────────────────────────
// USER REPORT 2026-11-23: "if updated or editing a row, can we keep the scroll
// of the table in the same position so we don't have jumps so refreshing is
// more smooth?" A panel's refresh replaces its host's innerHTML, which throws
// away every scroll region inside it. The host survives, so the positions are
// restored by PATH — and the path must still resolve after the rows changed.
{
  function fakeNode(kids) {
    var n = { children: kids || [], scrollTop: 0, scrollLeft: 0, parentNode: null };
    (kids || []).forEach(function (k) { k.parentNode = n; });
    n.querySelectorAll = function () {
      var out = [];
      (function walk(x) {
        (x.children || []).forEach(function (c) { out.push(c); walk(c); });
      })(n);
      return out;
    };
    return n;
  }
  function shape() {
    // host > [ header, scroller > [ rowA, rowB ] ]
    var rows = [fakeNode(), fakeNode()];
    var scroller = fakeNode(rows);
    var host = fakeNode([fakeNode(), scroller]);
    return { host: host, scroller: scroller };
  }

  var a = shape();
  a.scroller.scrollTop = 540;
  a.scroller.scrollLeft = 180;
  var saved = S.captureScroll(a.host);
  assert.equal(saved.length, 1, 'only the scrolled element is captured (got ' + saved.length + ')');
  assert.equal(saved[0].path, '1', 'captured by its path from the host (got ' + JSON.stringify(saved[0].path) + ')');

  // The rebuild: same shape, DIFFERENT row count (an edit can add/remove rows).
  var b = shape();
  b.scroller.children = [fakeNode(), fakeNode(), fakeNode()];
  b.scroller.children.forEach(function (k) { k.parentNode = b.scroller; });
  S.restoreScroll(b.host, saved);
  assert.equal(b.scroller.scrollTop, 540, 'the table keeps its vertical position across the rebuild');
  assert.equal(b.scroller.scrollLeft, 180, '…and its horizontal one');

  // A scroller that no longer exists is skipped, not thrown over.
  var c = fakeNode([fakeNode()]);
  assert.doesNotThrow(function () { S.restoreScroll(c, saved); },
    'a path that no longer resolves is skipped silently');

  // `keepScroll` is the seam a panel calls: it returns the repaint's value and
  // restores even when the repaint throws.
  var d = shape();
  d.scroller.scrollTop = 300;
  var ret = S.keepScroll(d.host, function () { return 'done'; });
  assert.equal(ret, 'done', 'keepScroll returns the repaint value');
  assert.equal(d.scroller.scrollTop, 300, 'and leaves the position alone');

  // WIRING: the two tables this was reported on go through the seam.
  var optSrc = fs.readFileSync(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
  var closetSrc = fs.readFileSync(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
  var soft = optSrc.slice(optSrc.indexOf('function _softRefreshAll'), optSrc.indexOf('var _closetFetchDone'));
  assert.match(soft, /captureScroll\(slot\)/, 'the optimizer captures the scroll before its rebuild');
  assert.match(soft, /restoreScroll\(slot, savedScroll\)/, '…and restores it after');
  assert.match(soft, /focus\(\{ preventScroll: true \}\)/,
    'the search focus no longer scrolls the table to the top on every keystroke');
  var repaint = closetSrc.slice(closetSrc.indexOf('var _repaintCloset = function'), closetSrc.indexOf('slotEl._gcRepaintCloset'));
  assert.match(repaint, /captureScroll\(slotEl\)/, 'the closet captures its table scroll on repaint');
  assert.match(repaint, /restoreScroll\(slotEl, savedScrollR\)/, '…and restores it');
  assert.match(closetSrc, /refresh: function \(slotEl, props\) \{[\s\S]{0,220}?restoreScroll\(slotEl, keep\)/,
    'a shell refresh keeps the closet scroll too');
}

// ── The search fold: every search input ignores accents ─────────────────────
// User request 2026-11-30: "when filtering ignore accents i.e. apply this to any
// search input". One normaliser (`foldSearch`) is exported so a panel's own
// filter and `wireSearch` cannot answer the same word differently; these
// assertions pin the fold itself and the wiring that every `wireSearch` panel
// (Discovery, History, …) inherits.
(function () {
  var S = loadSharedPanel()._sharedPanel;
  assert.strictEqual(typeof S.foldSearch, 'function', 'the fold is on the shared bridge');
  assert.strictEqual(S.foldSearch('Peñón'), 'penon', 'ñ folds to n');
  assert.strictEqual(S.foldSearch('Mochila de día'), 'mochila de dia', 'á/í fold, case too');
  assert.strictEqual(S.foldSearch('  ÜBER  '), 'uber', 'the outer space is trimmed with the case');
  assert.strictEqual(S.foldSearch('Ça va — façade'), 'ca va — facade', 'ç folds and the dash survives');
  assert.strictEqual(S.foldSearch(null), '', 'a missing value is the empty query');
  assert.strictEqual(S.searchMatches('Peñón de Ifach', 'penon'), true, 'searchMatches compares folded forms');
  assert.strictEqual(S.searchMatches('Sierra Nevada', 'penon'), false, '…and still refuses a real miss');

  // The wiring: a query typed without accents finds the accented row.
  function fakeInput() {
    var handlers = {};
    return {
      value: '',
      addEventListener: function (type, fn) { handlers[type] = fn; },
      fire: function (v) { this.value = v; handlers.input(); },
      focus: function () {},
    };
  }
  function fakeItem(text) {
    return { textContent: text, style: { display: '' } };
  }
  var input = fakeInput();
  var rows = [fakeItem('Peñón de Ifach · Sella'), fakeItem('Sierra Nevada')];
  var container = {
    querySelector: function (sel) { return sel === '#probe-search' ? input : null; },
    querySelectorAll: function () { return rows; },
  };
  S.wireSearch(container, 'probe-search', '.row');
  input.fire('penon');
  assert.strictEqual(rows[0].style.display, '', 'the accented row stays visible for an unaccented query');
  assert.strictEqual(rows[1].style.display, 'none', 'and the row that does not match is hidden');
  input.fire('sella');
  assert.strictEqual(rows[0].style.display, '', 'a plain word still matches');
  input.fire('PEÑON');
  assert.strictEqual(rows[0].style.display, '', 'and an accented UPPER-CASE query matches too');
  input.fire('');
  assert.strictEqual(rows[1].style.display, '', 'an empty query restores every row');
  console.log('search fold: all assertions passed');
})();
