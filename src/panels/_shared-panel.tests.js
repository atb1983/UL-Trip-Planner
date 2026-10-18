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
  assert.ok(captured.opts.props.html.includes('trip-detail-share'), 'subpanel body includes the Share action');
  assert.strictEqual(typeof fakeBtn._fn, 'function', 'Share button gets a click handler');
  assert.ok(captured.opts.props.html.includes('trip-detail-replan'), 'subpanel body includes the Replan action');
  assert.strictEqual(typeof fakeReplanBtn._fn, 'function', 'Replan button gets a click handler');
  // Calendar button: same subpanel, one OWNER for the event shape (the button
  // must exist and be wired, or the trip-detail surface has no export at all).
  assert.ok(captured.opts.props.html.includes('trip-detail-calendar'),
    'subpanel body includes the Add-to-calendar action');
  assert.strictEqual(typeof fakeCalBtn._fn, 'function', 'Add-to-calendar button gets a click handler');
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
    startDate: '2026-04-01',
  });
  assert.strictEqual(live.origin, 'Malagon', 'origin label');
  assert.strictEqual(live.originLat, 39.05, 'origin position rides with the label');
  assert.strictEqual(live.destination, 'Madrid', 'destination label');
  assert.strictEqual(live.destinationLon, -3.7, 'destination position');
  assert.strictEqual(live.activity, 'Hiking', 'activity (the hydrator maps display names and ids)');
  assert.strictEqual(live.durationDays, 3, 'length');
  assert.strictEqual(live.estimatedDistance, 42.5, 'distance (the resolver reads estimatedDistance)');
  assert.strictEqual(live.tripName, undefined, 'the name is NOT carried — a re-planned trip is a new trip');
  assert.strictEqual(live.routeId, undefined, 'the route is NOT carried — Saved Routes owns that association');
  assert.strictEqual(live.startDate, undefined, 'the dates are NOT carried — the plan is for the user\'s next window');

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

// ─── wireOpenFullBtn: the CTA survives the panel repainting its body ───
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
