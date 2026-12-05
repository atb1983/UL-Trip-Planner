/**
 * JournalFullWidget.tests.js — Side-panel companion inspector widget tests.
 *
 * Run: node src/views/widgets/JournalFullWidget.tests.js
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

/**
 * Remove ESM syntax for the vm sandbox.
 *
 * The import strip used to match ONE-LINE imports only (`[^;]+;`), so the first
 * multi-line import added to this widget reached the sandbox intact and the whole
 * block failed to parse — the same "a strip that handles one shape" defect the
 * store's export clause hit, and the static check below existed precisely to
 * keep imports out of this file. Reading the pack's state through GearPackCore's
 * seams is the right call (a raw `td_gear_*` read is the ownership violation
 * `audit:gear-storage-ownership` exists to catch), so the strip is widened to the
 * whole statement — braces, newlines and all — and the imported names are
 * STUBBED rather than left undefined.
 *
 * The stubbing is the part that matters: an import stripped to nothing leaves the
 * identifiers undefined, every call site throws, and a `try {} catch {}` around
 * it turns the whole feature into a silent no-op that the suite passes. A strip
 * must remove the SYNTAX, not the behaviour.
 */
function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/**
 * The seams this widget imports, with inert defaults. A group overrides the ones
 * it exercises. `importedSeams()` is parsed from the SOURCE, so a new import that
 * nobody stubbed fails the static check instead of quietly vanishing.
 */
const IMPORT_STUBS = {
  _gpGetPackedState: function () { return {}; },
  _gpGetGearItems: function () { return []; },
  _gpPackedKeySet: function () { return {}; },
  // The plan-row vocabulary the gear page collapses by (same regex as
  // GearPackCore's `_planBaseKeyOf`).
  _gpPlanBaseKey: function (name) {
    const raw = String(name || '');
    const stripped = raw.replace(/(?:\sx\d+|\s\d+(?:\.\d+)?(?:L|kg))$/, '');
    if (stripped === raw) return '';
    return stripped.toLowerCase().replace(/[^a-z0-9]/g, '');
  },
  _gpPlanRowNames: function () { return []; },
  // The REAL normalizer's shape — lowercase, non-alphanumerics dropped. A stub
  // that only lowercases answers `puffy jacket 🧥` and `Puffy Jacket` with two
  // different keys, so a card that compares names would pass here and miss the
  // item in the app.
  _gpNormGearName: function (n) { return String(n == null ? '' : n).toLowerCase().replace(/[^a-z0-9]/g, ''); },
  _gpGearRowWeight: function () { return 0; },
  _gpGetUsedState: function () { return {}; },
  _gpMergeGhostRows: function () {},
  /* The taxonomy + role seams, answering AS THE ROW SAYS by default (rank 0 = keep
     the harness order) so a group can override only the one behaviour it asserts.
     They are stubbed rather than left undefined because an unstubbed seam is
     undefined at runtime, the caller's guard swallows it, and the suite stays
     green while the feature is dead — the failure mode this map exists to stop. */
  _gpCatOfItem: function (it) { return (it && it.category) || 'Other'; },
  _gpCatKey: function (c) { return String(c || 'Other'); },
  _gpCatLabel: function (c) { return String(c || 'Other'); },
  _gpCatIcon: function () { return '📦'; },
  _gpCatRank: function () { return 0; },
  _gpChecklistSubRank: function () { return 0; },
  _gpCountsAs: function () { return 'carry'; },
  _gpItemVisual: function () { return '📦'; },
  /* Gear care (js/gear-care.mjs): the aftercare plan and its tick store. The
     defaults are the "nothing to care for / nothing ticked" answers — an empty
     plan is a real answer there, and the tab states it. A group that asserts a
     step overrides `gcCarePlan`, and one that asserts a tick overrides the three
     store verbs. */
  gcFactsFromTrip: function () { return {}; },
  gcCarePlan: function () { return []; },
  gcCareDoneMap: function () { return {}; },
  gcCareSetDone: function () { return {}; },
  gcCareClearDone: function () { return {}; },
  gcCareProgress: function () { return { done: 0, total: 0, pct: 0 }; },
  gcCareStepId: function (id, i) { return String(id) + ':' + String(i); },
  gcCareItemProgress: function (item) {
    return { done: 0, total: (item && Array.isArray(item.steps)) ? item.steps.length : 0 };
  },
  gcCareTripKey: function () { return 'current'; },
};

/** Every local name the source imports — the ALIAS wherever one is declared. */
function importedSeams(src) {
  const out = [];
  const re = /import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]/g;
  let m;
  while ((m = re.exec(src))) {
    const clause = m[1];
    const braced = /\{([\s\S]*?)\}/.exec(clause);
    if (!braced) continue;
    for (const part of braced[1].split(',')) {
      const bits = part.trim().split(/\s+as\s+/);
      const name = (bits[1] || bits[0] || '').trim();
      if (name) out.push(name);
    }
  }
  return out;
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'JournalFullWidget.mjs'), 'utf8');
// The Trip Summary CARD's renderer moved out of the journal module (user
// request 2026-11); JournalFullWidget keeps only the adapter that hands it the
// shared journal services, so the sandbox must load it the way the shell does.
const summaryWidgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripSummaryWidget.mjs'), 'utf8');
// The trip → Trip Designer handoff (seed builder + exit sequence) is
// window._sharedPanel's, so the REAL module is loaded into every sandbox below.
// A stub would let this widget's delegation pass while the seam it delegates to
// does nothing — the exact defect that made "Replan Trip" open a blank designer.
const sharedPanelSrc = fs.readFileSync(
  path.join(WIDGET_DIR, '..', '..', 'panels', '_shared-panel.mjs'), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?script>/g, '');
// The REAL service, so the completeness/anchor assertions below run against the
// one canonical model rather than a stub of it.
const serviceSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'JournalService.mjs'), 'utf8');
const JOURNAL_KEY = 'td_active_trip_journal';

/** Load the canonical service into a sandbox (attaches window.JournalService). */
function loadService(sb) {
  vm.runInContext(stripEsm(serviceSrc), sb);
  return sb.window.JournalService;
}

function buildMockSlot(overrides) {
  const slot = {
    _innerHTML: '',
    _listeners: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelectorAll(sel) {
      return [];
    },
    querySelector(sel) {
      return {
        addEventListener: (type, fn) => { slot._listeners[sel + ':' + type] = fn; },
        click: () => { if (slot._listeners[sel + ':click']) slot._listeners[sel + ':click'](); }
      };
    }
  };
  if (overrides) Object.assign(slot, overrides);
  return slot;
}

// Capture what a text export would download: the widget builds the blob and
// clicks an <a download>, so the sandbox needs its own Blob/URL/document.body
// and a recording anchor.
function installTextDownloadCapture(sb) {
  const cap = { text: null, filename: null, clicks: 0 };
  sb.document.body = { appendChild: function () {}, removeChild: function () {} };
  // The anchor is where the filename lands (`a.download = …`), so the stub
  // records it as it is set and counts the click that starts the download.
  sb.document.createElement = function () {
    const a = { setAttribute: function () {}, click: function () { cap.clicks++; } };
    Object.defineProperty(a, 'download', {
      set: function (v) { cap.filename = v; },
      get: function () { return cap.filename; },
    });
    return a;
  };
  sb.Blob = function (parts) { cap.text = parts.join(''); };
  sb.URL = { createObjectURL: function () { return 'blob:journal'; }, revokeObjectURL: function () {} };
  sb.setTimeout = function (fn) { try { fn(); } catch (_) {} return 0; };
  return cap;
}

function buildSandbox(opts) {
  opts = opts || {};
  const doc = {
    getElementById: function() { return null; },
    querySelector: function() { return null; },
    querySelectorAll: function() { return []; },
    createElement: function() { return { textContent: '', setAttribute: function() {} }; },
    head: { appendChild: function() {} },
  };
  const store = opts.localStorage || {};
  const win = {
    console: console,
    localStorage: {
      getItem: function (k) { return (k in store) ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; }
    },
    WidgetRegistry: { register() {} },
  };
  if (opts.inspector) win.globalRightInspector = opts.inspector;
  if (opts.globals) Object.assign(win, opts.globals);
  const sb = {
    console: console,
    document: doc,
    window: win,
    localStorage: win.localStorage,
  };
  const ctx = vm.createContext(sb);
  // The ONE distance resolver (js/trip-distance.mjs), run in BEFORE the widget: it is
  // reached through its frozen bridge rather than an import (PR-SEP-91). Three sites
  // here resolved the alias family themselves, in two different orders. PR-SEP-15 / D26.
  vm.runInContext(stripEsm(require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', '..', 'js', 'trip-distance.mjs'), 'utf8')),
    ctx, { filename: 'trip-distance.mjs' });
  // …and the shared panel module the "Plan similar trip" handoff delegates to.
  vm.runInContext(sharedPanelSrc, ctx, { filename: '_shared-panel.mjs' });
  vm.runInContext(stripEsm(summaryWidgetSrc), ctx, { filename: 'TripSummaryWidget.mjs' });
  return ctx;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('JournalFullWidget.mjs: static source check', (t) => {
    // Not "no import statements" — that was a rule about the HARNESS, not the
    // product, and it pushed a surface that needed the pack's real seams toward
    // a private storage read instead. The rule that matters is that every import
    // is a known, stubbed seam: a new one cannot arrive undefined and vanish
    // behind a try/catch.
    const seams = importedSeams(mjsSrc);
    t.assert(seams.length > 0, 'the widget declares its imported seams (found ' + seams.length + ')');
    const unstubbed = seams.filter((n) => !(n in IMPORT_STUBS));
    t.assert(unstubbed.length === 0,
      'every imported seam is stubbed in this harness — an unstubbed one is undefined at runtime, '
        + 'throws inside a try/catch, and passes the suite while the feature is dead (found: '
        + (unstubbed.join(', ') || 'none') + ')');
    // …and they are the pack's OWN seams, not a re-read of its storage keys.
    t.assert(!/localStorage\.getItem\('td_gear_/.test(mjsSrc),
      'the widget does not read the pack\'s storage keys directly — GearPackCore owns them');
    // One handoff, one implementation: the seed builder + exit sequence live in
    // _sharedPanel (the trip-detail view's "Replan Trip" uses the same call).
    // A private copy here is how the two drifted apart, and the panel's copy
    // seeded `last_mission_params` — a key no mount reads.
    t.assert(mjsSrc.indexOf('_jfSimilarTripSeed') === -1 &&
      mjsSrc.indexOf('window._sharedPanel') !== -1 &&
      /\.planTripFromRecord\(/.test(mjsSrc),
      'the trip→designer handoff is delegated to _sharedPanel.planTripFromRecord (no private second copy)');
    t.assert(/window\.mountJournalFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountJournalFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('JournalFull'/.test(mjsSrc), 'WidgetRegistry.register called');
    // A SCROLLABLE TAB BAR (user request 2026-11-27: "make this scrollable"):
    // seven tabs (Briefing / Timeline / Route / Hydration / Gear / Journal /
    // Gear care) cannot share one row at phone or inspector width, so the row
    // scrolls and the tab the mount opened on is brought back into the visible
    // band — otherwise a restarted session selects a tab nobody can see.
    t.assert(/function _jfRevealActiveTab\(root\)/.test(mjsSrc)
      && /revealActiveTab: _jfRevealActiveTab/.test(mjsSrc)
      && /_tsRevealActiveTab\(slotEl\)/.test(summaryWidgetSrc),
      'the summary tab bar reveals its selected tab through the journal module');
    const journalCss = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'styles', 'JournalWidget.css'), 'utf8');
    t.assert(/\.jfd-tabs \{[^}]*overflow-x: auto/.test(journalCss),
      '.jfd-tabs scrolls horizontally instead of squeezing its labels');
    t.assert(/\.jfd-tab \{[^}]*flex: 0 0 auto/.test(journalCss),
      'and its tabs keep their content width rather than an equal share');
    // The shared confirm dialog (globalShowConfirmDialogV2) remains the
    // canonical destructive-confirm fallback for the historical Delete Trip
    // action (the companion no longer offers Finish Trip — user request — so
    // no Complete Trip confirm exists in this module anymore).
    t.assert(summaryWidgetSrc.indexOf("else if (typeof window.globalShowConfirmDialogV2 === 'function')") !== -1 &&
      summaryWidgetSrc.indexOf('title: \'Delete Trip\'') !== -1, 'the Delete Trip confirm falls back to globalShowConfirmDialogV2 (no silent skip)');
    // Composed trip-pack export (user request 2026-09): the summary Export
    // PDF composes summary + journal + gear + pitch pages via the shared
    // PrintExport.openTripPackPdf; the journal editor/companion keep their
    // journal-only export (_jfExportJournalPdf) as the journal plugin's own.
    t.assert(/function _jfExportTripPackPdf/.test(mjsSrc) && /_jfPackMission/.test(mjsSrc),
      'summary export builds a composed trip-pack (mission + journal + gear + pitch)');
    // …and the Pack Load Map page (user request 2026-10): `loadMap` follows the
    // GEAR page's own gate, because a map of "where the gear goes" beside a gear
    // page the trip left out would answer for a list the document does not
    // contain. `true` resolves the payload from the map's own module.
    t.assert(mjsSrc.indexOf('window.PrintExport.openTripPackPdf') !== -1
      && mjsSrc.indexOf('openTripPackPdf(mission, { journal: jrnPayload, gear: gearPayload, pitch: pitchPayload, loadMap: loadMapPayload, hydration: hydrationPayload, care: carePayload, meals: mealsPayload })') !== -1,
      'composed export passes gated journal + gear + pitch + hydration + care + consumption logs to the shared pack renderer');
    // The CONSUMPTION LOGS (user request: "add the consumption log pages to the
    // trip PDF"). The planner owns those stores, so the payload is asked of its
    // own bridge (`hnpPrintTripReport.payload`) rather than rebuilt here, and
    // it follows the hydration page's plugin gate.
    t.assert(/var mealsPayload = null;[\s\S]{0,400}if \(_enabled\('hydrationNutrition'\)\)/.test(mjsSrc),
      'the consumption-log payload is gated on the hydrationNutrition plugin');
    t.assert(mjsSrc.indexOf("typeof window.hnpPrintTripReport.payload === 'function'") !== -1
      && mjsSrc.indexOf('mealsPayload = window.hnpPrintTripReport.payload(') !== -1,
      'and its rows come from the planner\'s own payload bridge');
    // The Gear care page (user request: the aftercare steps travel with the
    // trip). The RULES are js/gear-care.mjs's (`window.GearCare`), shared with
    // the wrap card — this module only hands over the facts the export already
    // has, and the page follows the GEAR page's own gate.
    t.assert(/var carePayload = null;[\s\S]{0,600}if \(gearPayload\) \{/.test(mjsSrc),
      'the care payload is gated on the gear page it follows');
    t.assert(mjsSrc.indexOf('carePayload = { draft: trip || mission || {}, gearNames: careNames, wet: _jfTripWasWet(trip || mission) };') !== -1,
      'built from the trip, the pack\'s own names and whether that trip was wet');
    t.assert(/function _jfTripWasWet\(trip\)/.test(mjsSrc)
      && /rainPercent/.test(mjsSrc),
      'wet is read from the trip\'s own weather fields, never invented');
    // The Hydration & Nutrition page (user report 2026-10: the export "does not
    // include the hydration and nutrition"). Its data is the planner's, so the
    // payload is built from the scenario bridge and the meal store — never a
    // second estimate — and it is gated on the plugin that owns the answer.
    t.assert(/var hydrationPayload = _enabled\('hydrationNutrition'\) \? _jfHydrationPayload\(trip\) : null;/.test(mjsSrc),
      'the hydration page is gated on the hydrationNutrition plugin');
    t.assert(/function _jfHydrationPayload\(trip\)/.test(mjsSrc)
      && mjsSrc.indexOf('calc.calculate(calc.tripDraftScenario(trip || {}))') !== -1,
      'and its numbers come from the planner\'s own calculateScenario call');
    t.assert(/if \(!scen \|\| scen\.warning\) return null;/.test(mjsSrc),
      'a scenario that measured nothing (engine warning) prints no page');
    t.assert(mjsSrc.indexOf('M.surfaceTripKey') !== -1 && mjsSrc.indexOf('M.getSelection(key)') !== -1,
      'the meal rows are the trip\'s own picks, under the store\'s surfaceTripKey');
    // The summary page's Timeline and Route sections are rendered from fields
    // this projection used to drop.
    t.assert(/confirmedAt: \(trip && trip\.confirmedAt\) \|\| mp\.confirmedAt \|\| ''/.test(mjsSrc)
      && /deployedAt: \(trip && trip\.deployedAt\) \|\| mp\.deployedAt \|\| ''/.test(mjsSrc)
      && /completedAt: \(trip && trip\.completedAt\) \|\| mp\.completedAt \|\| ''/.test(mjsSrc),
      'the composed mission carries the confirm/deploy/complete stamps the Timeline prints');
    t.assert(/waypoints: \(trip && Array\.isArray\(trip\.waypoints\) && trip\.waypoints\.length\)/.test(mjsSrc),
      'and the route waypoints its Route section prints');
    t.assert(mjsSrc.indexOf('var loadMapPayload = gearPayload ? true : null;') !== -1,
      'and the load-map page is gated on the gear page it belongs to');
    t.assert(mjsSrc.indexOf('_jfExportJournalPdf(state, trip)') !== -1 && mjsSrc.indexOf('openJournalPdf') !== -1,
      'journal-only export retained as the journal plugin\'s own PDF path');

    // The gear page is the PACK's own list — the same projection the gear
    // summary's standalone export renders. `mission.totalList` is the trip
    // RESULT, so reading it here printed gear the user never packed, and printed
    // NO gear page at all once that result was cleared (which a live trip does),
    // while the gear summary's own export sat one button away (user request:
    // "the gear summary got an export PDF feature, we need to use it and embed
    // the generated pdf into our Export PDF").
    t.assert(/var packState = _gpGetPackedState\(\) \|\| \{\};/.test(mjsSrc)
      && /var universe = _gpGetGearItems\(\) \|\| \[\];/.test(mjsSrc)
      && /if \(!ckey\) continue;/.test(mjsSrc)
      && /copy\.isPacked = packState\[ckey\] === true;/.test(mjsSrc),
      'the composed export filters the gear universe by the TRIP\'s checklist — the pack, never the whole closet');
    t.assert(/if \(!gear && mission && Array\.isArray\(mission\.totalList\)/.test(mjsSrc),
      '…and keeps mission.totalList only as the fallback for a caller with no pack of its own');
    // The food & water sheet travels as the PANEL's payload and is rendered by
    // PrintExport — the same builder the panel's own print uses, so the PDF page
    // and the sheet cannot be two documents (user request).
    t.assert(/hnpPrintTripReport\.payload/.test(mjsSrc) && /meals: mealsPayload/.test(mjsSrc),
      'the composed export carries the hydration panel\'s payload for its food & water page');
    t.assert(/var gear = \(mission && Array\.isArray\(mission\.totalList\) && mission\.totalList\.length\) \? mission\.totalList : null;/.test(mjsSrc) === false,
      'the result list is no longer the export\'s primary gear source');
  });

  // THE PRINTED PAGE, DRIVEN (user report: the PDF listed Water Carry 1.0L AND
  // 0.7L while the meal planner stated one amount). A step appends a new
  // spelling while an older checklist entry survives, so the page iterates two
  // keys for one plan row. The plan's authorship order says which is current.
  await tester.group('composed export: one row per plan base, the newest amount', (t) => {
    const captured = { pack: null };
    const sb = buildSandbox({ localStorage: { plugin_journal: 'true' } });
    const seams = Object.assign({}, IMPORT_STUBS, {
      _gpPlanRowNames: function () { return ['watercarry07l', 'watercarry10l']; },
      _gpGetPackedState: function () {
        return { 'Water Carry 0.7L': false, 'Water Carry 1.0L': false };
      },
      _gpGetGearItems: function () {
        return [
          { name: 'Water Carry 0.7L', category: 'Cook & Hydration', weight: 700 },
          { name: 'Water Carry 1.0L', category: 'Cook & Hydration', weight: 1000 },
        ];
      },
    });
    Object.assign(sb, seams);
    Object.assign(sb.window, seams);
    sb.window.PrintExport = {
      openTripPackPdf: function (mission, pack) { captured.mission = mission; captured.pack = pack; return true; },
    };
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    t.assert(typeof sb.window._jfExportTripPackPdf === 'function', 'the composed export is exposed');
    sb.window._jfExportTripPackPdf({ days: { D0: { notes: 'Rain' } } }, { id: 't1', origin: 'Sierra' });
    const gear = captured.pack && captured.pack.gear;
    t.assert(Array.isArray(gear),
      'the page hands PrintExport a gear list (got ' + JSON.stringify(captured.pack && captured.pack.gear) + ')');
    t.assert(gear.length === 1, 'one gear row per plan base (got ' + JSON.stringify(gear) + ')');
    t.assert(gear[0] && gear[0].name === 'Water Carry 1.0L',
      'and it states the newest plan amount (got ' + JSON.stringify(gear) + ')');
    // THE ROUTE RIDES WITH THE TRIP (user report 2026-12-05: "trip route is
    // not exported"). The active trip keeps its route on the draft's `route`
    // record; the projection used to forward only `waypoints`, which a routed
    // trip has none of, so the PDF printed no route page at all.
    const routed = { id: 't2', origin: 'Sierra',
      route: { name: 'Pass loop', waypoints: [{ name: 'Trailhead', lat: 41.1, lon: -4.1 }],
        routeFeature: { geometry: { coordinates: [[-4.1, 41.1, 1200], [-4.5, 41.5, 1500]] } } } };
    sb.window._jfExportTripPackPdf({ days: {} }, routed);
    const sent = captured.mission || {};
    t.assert(sent.route && sent.route.name === 'Pass loop',
      'the trip\u2019s route record is handed to the PDF (got ' + JSON.stringify(sent.route) + ')');
    t.assert(Array.isArray(sent.waypoints) && sent.waypoints.length === 1
      && sent.waypoints[0].name === 'Trailhead',
      'and its stops travel with it (got ' + JSON.stringify(sent.waypoints) + ')');
  });

  await tester.group('Gear Packed tab: the live checklist and the dead weight', (t) => {
    // User: "this is not showing what we really pakced in the gear checklist,
    // nor the deadweight" — the card printed "No gear list recorded for this
    // trip" over a checklist the user had filled in, because `totalList` is a
    // field of the mission PAYLOAD and this trip's record did not carry one.
    //
    // The card is built through `_jfBuildGearTab`, reached from the module's own
    // scope, so it is driven here through the mount with a journal record that
    // has NO totalList — the exact shape that produced the empty card.
    const gearStubs = (over) => Object.assign({}, IMPORT_STUBS, over);
    const items = [
      { name: 'Kestrel 28', category: 'Backpack 🎒', weight: 1100 },
      { name: 'Ridgeline', category: 'Shelter ⛺', weight: 900 },
      { name: 'Down Parka', category: 'Clothing 🧥', weight: 450 },
    ];
    // The pack's OWN normalized index, as `_packedKeySet` builds it: only the
    // rows that are `true`, keyed by the normalized name.
    const packedKeys = (map) => {
      const set = {};
      Object.keys(map || {}).forEach((k) => {
        if (map[k] !== true) return;
        const n = String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
        if (n) set[n] = true;
      });
      return set;
    };

    // 1. Neither a record nor a checklist — the honest empty card.
    const archived = gearStubs({
      _gpGetGearItems: function () { return []; },
      _gpGetPackedState: function () { return {}; },
    });
    // 2. With no record, the pack's OWN state answers, through its seams, and the
    //    item list enriches the rows with their real category and weight.
    const live = gearStubs({
      _gpGetGearItems: function () { return items; },
      _gpGetPackedState: function () { return { 'kestrel 28': true, ridgeline: true, 'down parka': true }; },
      _gpPackedKeySet: function (map) { return packedKeys(map); },
      _gpGearRowWeight: function (it) { return Number(it && it.weight) || 0; },
      _gpGetUsedState: function () { return { 'down parka': false }; },
    });
    // 3. THE REPORTED CASE (user: "it always shows this even if I did packed some
    //    items"): the checklist is filled and the item list is EMPTY — no plan,
    //    nothing in the closet — which is the shape the card's old intersection
    //    read threw away. One row is a GHOST, which only the pack's own merge can
    //    name (it has no closet twin), and one is flagged unused.
    const liveNoUniverse = gearStubs({
      _gpGetGearItems: function () { return []; },
      _gpGetPackedState: function () { return { 'Kestrel 28': true, 'Trail Butter 🥜': true }; },
      _gpPackedKeySet: function (map) { return packedKeys(map); },
      _gpMergeGhostRows: function (list) {
        list.push({ name: 'Trail Butter 🥜', category: 'Food 🍫', weight: 130 });
      },
      _gpGearRowWeight: function (it) { return Number(it && it.weight) || 0; },
      _gpGetUsedState: function () { return { 'kestrel 28': false, 'trail butter': true }; },
    });
    // 4. A finished trip WITH a record: the record is the pack, and today's
    //    checklist must never be substituted for it.
    const archivedRecord = gearStubs({
      _gpGetGearItems: function () { return items; },
      _gpGetPackedState: function () { return { 'Live Only Item': true }; },
      _gpPackedKeySet: function (map) { return packedKeys(map); },
      _gpGearRowWeight: function (it) { return Number(it && it.weight) || 0; },
      _gpGetUsedState: function () { return { 'down parka': false }; },
    });

    const src = fs.readFileSync(path.join(WIDGET_DIR, 'JournalFullWidget.mjs'), 'utf8');
    t.assert(/_gpGetPackedState\(\)/.test(src),
      'the card falls back to the pack\'s own packed state when the trip record carries no list');
    t.assert(/_gpGearRowWeight\(/.test(src),
      '…and weights its rows through gearRowWeight, the same estimator the pack and the weight card use');
    t.assert(/Dead weight/.test(src) && /_gpGetUsedState\(\)/.test(src),
      'the card states the dead weight, read from the used-state the toggle writes');
    t.assert(/_gpMergeGhostRows\(/.test(src),
      '…after merging the ghost rows, so a recommendation packed from the pack keeps its category and weight');
    t.assert(/jfd-gear-src/.test(src),
      '…and says the rows came from the current checklist, because this tab also serves finished trips');
    // The row set is the CHECKLIST, not its intersection with the pack's item
    // list. This is the shape the user's bug lived in: a walk over the universe
    // that kept only ticked names, so an unresolved universe deleted every row.
    t.assert(/for \(var _pk in _livePacked\)/.test(src),
      'the row set is built by walking the pack\'s own packed map');
    t.assert(!/for \(var _li = 0; _li < _universe\.length/.test(src),
      '…and not by walking the item list and filtering on `_liveKeys` (the intersection that erased a filled checklist)');
    // The empty state is a class now, not an inline `style` attribute that no
    // stylesheet can restyle and no locale can translate.
    t.assert(!/style="font-size:11px;color:var\(--text-tertiary/.test(src),
      'the empty state is a class, not an inline style attribute');
    t.assert(/class="jfd-empty"/.test(src),
      '…and the class it uses is one the stylesheet owns');

    // The stubs are REAL inputs and the card is really rendered, because source
    // shape alone is the weak kind of assertion: disabling either new branch
    // (`if (false)`) leaves every string in the file in place and a shape-only
    // suite green. These two assertions read the OUTPUT.
    // Reads ONE row out of the rendered list — naming what a row carries is the
    // claim these assertions make, and a regex over the whole document cannot
    // tell two adjacent rows apart.
    const rowFor = (html, name) => {
      const rows = html.split('<div class="jfd-gear-row');
      const cell = '<span class="jfd-gear-name">' + name + '</span>';
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].indexOf(cell) !== -1) return rows[i];
      }
      return '';
    };
    const renderGearTab = (stubs, props) => {
      const sb = buildSandbox({ localStorage: { plugin_journal: 'true' } });
      // BOTH places, and the reason is worth stating: the module reads these as
      // BARE identifiers (`_gpGetPackedState()`), which a vm context resolves on
      // its own global object — `sb` — while everything else in this widget goes
      // through `window`. Stubbing only `sb.window` left every seam undefined, the
      // card silently took its archive path, and BOTH stub sets rendered
      // byte-identical output: a test that looks exercised and is not.
      Object.assign(sb, stubs);
      Object.assign(sb.window, stubs);
      vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
      const slot = buildMockSlot();
      // `tab: 'gear'` + a trip record = the historical Gear Packed tab, and it is
      // plugin-gated (`_gearOn`), which defaults on.
      sb.window.mountJournalFull(slot, props || { trip: { id: 't1', origin: 'Sierra' }, tab: 'gear' });
      return slot._innerHTML || '';
    };
    // The same harness for the Hydration & Nutrition tab, which reads TWO stores
    // (the meal library's selection and the consumption log). Both are keyed by
    // the CURRENT planner trip, which is why this tab looked reset on a finished
    // one — so a test of the fix has to hand it a store that answers with the
    // WRONG trip and prove the record still wins.
    const renderHnpTab = (stubs, props) => {
      const sb = buildSandbox({ localStorage: { plugin_journal: 'true' } });
      Object.assign(sb, stubs);
      Object.assign(sb.window, stubs);
      vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
      const slot = buildMockSlot();
      sb.window.mountJournalFull(slot, props || { trip: { id: 't1', origin: 'Sierra' }, tab: 'hnp' });
      return slot._innerHTML || '';
    };

    // (a) No record, a filled checklist → the card states the pack.
    const liveHtml = renderGearTab(live);
    t.assert(/Kestrel 28/.test(liveHtml) && /Ridgeline/.test(liveHtml),
      'with no trip record the card lists what the checklist actually holds');
    t.assert(!/No gear list recorded/.test(liveHtml),
      '…and no longer claims the trip recorded no gear list');
    t.assert(/Down Parka/.test(liveHtml) && /Dead weight/.test(liveHtml),
      '…including the item the user marked unused, under the dead-weight line');
    t.assert(/Backpack/.test(liveHtml) && /1100 g/.test(liveHtml),
      '…with the category and weight the item list resolves for the row');
    t.assert(/jfd-gear-dw-tag/.test(rowFor(liveHtml, 'Down Parka')),
      '…and the unused row itself carries the dead-weight mark');
    t.assert(/jfd-gear-src/.test(liveHtml),
      '…and says the rows came from the current checklist rather than the trip record');

    // (a2) The reported case: a filled checklist the item list cannot resolve at
    //      all, plus a ghost. Every packed name is a row; the unresolved one keeps
    //      its own spelling, and the ghost takes the category the pack merged in.
    const noUniverseHtml = renderGearTab(liveNoUniverse);
    t.assert(!/No gear list recorded/.test(noUniverseHtml),
      'a filled checklist with an empty item list no longer reports "no gear list recorded"');
    t.assert(/Kestrel 28/.test(noUniverseHtml) && /Trail Butter/.test(noUniverseHtml),
      '…both the closet name and the ghost-packed row are listed');
    t.assert(/2 items/.test(noUniverseHtml),
      '…and the chip counts the checklist, not the item list');
    t.assert(/Food/.test(noUniverseHtml),
      '…with the ghost\'s own category from the pack\'s merge');
    t.assert(/jfd-gear-dw-tag/.test(rowFor(noUniverseHtml, 'Kestrel 28')),
      'the item flagged unused is marked IN the list, not only counted above it');
    t.assert(!/jfd-gear-dw-tag/.test(rowFor(noUniverseHtml, 'Trail Butter')),
      '…and the item the user marked USED is not marked as dead weight');
    t.assert(/jfd-gear-dw-names">[^<]*Kestrel 28/.test(noUniverseHtml),
      '…and the dead-weight line names it');
    t.assert(!/jfd-gear-dw-names">[^<]*Trail Butter/.test(noUniverseHtml),
      '…while the used item stays out of that line');

    // (b) A record wins over the live checklist — a finished trip's pack is what
    //     its record says, and today's checklist must never overwrite history.
    const archivedHtml = renderGearTab(archived);
    t.assert(/No gear list recorded/.test(archivedHtml),
      'with neither a record nor a checklist the card still says so honestly');

    const recordHtml = renderGearTab(archivedRecord, {
      trip: {
        id: 't9',
        totalList: [{ name: 'Recorded Tent', category: 'Shelter', weight: 1400 }],
        missionParams: { totalList: [{ name: 'Recorded Tent', category: 'Shelter', weight: 1400 }] },
      },
      tab: 'gear',
    });
    t.assert(/Recorded Tent/.test(recordHtml),
      'a trip whose record carries a gear list lists THAT list');
    t.assert(!/Live Only Item/.test(recordHtml),
      '…and never today\'s checklist over a finished trip\'s record');
    t.assert(!/jfd-gear-src/.test(recordHtml),
      '…without claiming the rows came from the live checklist');

    // (c) THE FINISH SNAPSHOT (user report: "here the gear pack shows empty. we
    //     are not able to display it correctly when we finish the trip"). The
    //     entry carries `review.gear` — what the finish path writes onto the
    //     archive — so the card reads THAT pack, with its own used/worn facts and
    //     its own resolved weights. The live checklist is empty after the
    //     teardown, which is exactly why the empty card appeared over a trip that
    //     had a full pack.
    const reviewHtml = renderGearTab(archivedRecord, {
      trip: {
        id: 't10',
        origin: 'Ciudad Real, ES',
        review: {
          gear: [
            { name: 'Daypack 20-25 L', cat: 'Backpack', g: 450, used: true, worn: false },
            { name: 'Sun Hoody', cat: 'Clothing', g: 180, used: true, worn: true },
            { name: 'Puffy Jacket', cat: 'Clothing', g: 630, used: false, worn: false },
          ],
          deadWeightKg: 0.63,
          packKg: 1.2,
          hnp: { meals: [], servings: 0, consumed: 0, days: [] },
        },
      },
      tab: 'gear',
    });
    // PLAN vs CARRIED, IN KG (user request: "show the planned-vs-actual pack
    // weights in the archived gear tab in kg, not just per-item grams"). The
    // plan is captured at finish; carried = the record's own row weights
    // (450 + 630 in the bag) plus the worn 180 g, i.e. 1.26 kg against 1.20.
    t.assert(/jfd-gear-kg/.test(reviewHtml),
      'the archived gear tab states the pack weight in kg, not only as gram rows');
    t.assert(/Plan 1\.20 kg · carried 1\.26 kg/.test(reviewHtml),
      '…naming the plan and what the trip actually carried');
    t.assert(/jfd-gear-kg-delta[^>]*>\+0\.06 kg/.test(reviewHtml),
      '…with the delta that answers the question the card exists for');
    t.assert(!/No gear list recorded/.test(reviewHtml),
      'a finished trip with a review record no longer shows the empty gear card');
    t.assert(/Daypack/.test(reviewHtml) && /Puffy Jacket/.test(reviewHtml),
      '…the record\'s own rows are listed');
    t.assert(/3 items/.test(reviewHtml),
      '…and the chip counts the record, not the emptied checklist');
    t.assert(/450 g/.test(rowFor(reviewHtml, 'Daypack 20-25 L')),
      '…each row keeps the weight the pack resolved at finish');
    t.assert(/jfd-gear-dw-tag/.test(rowFor(reviewHtml, 'Puffy Jacket')),
      '…the unused row is the dead weight, from the record\'s own used flag');
    t.assert(!/jfd-gear-dw-tag/.test(rowFor(reviewHtml, 'Sun Hoody')),
      '…and a used row is not marked');
    t.assert(/data-role="worn"/.test(rowFor(reviewHtml, 'Sun Hoody')),
      '…while a worn row keeps its worn role, so it stays out of the packed weight');
    t.assert(!/Live Only Item/.test(reviewHtml),
      '…and today\'s checklist is never substituted for the record');

    // (c2) THE HNP RECORD (user report: "when I open the hydration and nutrition
    //      everything seems reset — I cannot review the trip's data"). The meal
    //      library and the consumption store are keyed by the CURRENT trip, so on
    //      a finished one they answered with the next trip's empty plan. The
    //      entry's `review.hnp` holds THIS trip's plan and log, and it must win —
    //      even with a live store that answers something else entirely.
    const strayStores = {
      MealLibrary: {
        surfaceTripKey: () => 'draft:current',
        // The NEXT trip's bucket: one meal nothing on this entry ever planned.
        getSelection: () => ({ 'live-meal': 1 }),
        listLibrary: () => [{ id: 'live-meal', en: { name: 'Live Meal From Another Trip' }, icon: '🍲' }],
      },
      hnpConsumptionStore: {
        getConsumption: () => ({ 'Live Meal From Another Trip': true }),
        getConsumptionState: () => ({ '2026-01-01': { 'Live Meal From Another Trip': true } }),
      },
    };
    const hnpRecordHtml = renderHnpTab(strayStores, {
      trip: {
        id: 't11',
        origin: 'Ciudad Real, ES',
        review: {
          gear: [],
          deadWeightKg: 0,
          hnp: {
            meals: [{ name: 'Overnight oats & nut butter', icon: '🥣', servings: 2 }],
            servings: 2,
            consumed: 1,
            days: [{ date: '2026-10-30', items: ['Overnight oats & nut butter'] }],
          },
        },
      },
      tab: 'hnp',
    });
    t.assert(/Overnight oats/.test(hnpRecordHtml),
      'the archived HNP tab lists the meals the finished trip PLANNED');
    t.assert(!/Live Meal From Another Trip/.test(hnpRecordHtml),
      '…and never the bucket the live planner has moved on to');
    t.assert(/1 \/ 1/.test(hnpRecordHtml),
      '…stating which of them the trip logged, from the record\'s own log');
    t.assert(/Days logged[\s\S]{0,80}>1</.test(hnpRecordHtml),
      '…and how many days carry a log, from the record rather than today');
    t.assert(/jfd-gear-src/.test(hnpRecordHtml),
      '…labelled as the finish record, so it never reads as a live plan');
    t.assert(!/No hydration & nutrition data recorded/.test(hnpRecordHtml),
      '…so the "nothing recorded" card no longer appears over a trip that recorded it');
    t.assert(/× 2/.test(hnpRecordHtml),
      '…with the pick\'s servings, which the record carries');

    // (c2b) THE PLAN IS READ LIVE (user report 2026-11: "this is showing the old
    //       water values, it is not updating when I change it in the hydration &
    //       nutrition meal planner"). A day's hydration fields are SEEDED from
    //       the plan and the seed is recorded in `day.prefilled`, so a seeded
    //       0.7 L is the OLD plan, not something the user logged. The tab has to
    //       state the plan the scenario NOW answers and must not print the seed
    //       as a log nobody made.
    const seededTrip = {
      id: 't12',
      origin: 'Ciudad Real, ES',
      days: {
        D0: {
          waterConsumed: 0.7,
          electrolytes: 2,
          nutritionCalories: 1500,
          nutritionProtein: 60,
          nutritionFoodKg: 0.6,
          prefilled: {
            waterConsumed: 0.7,
            electrolytes: 2,
            nutritionCalories: 1500,
            nutritionProtein: 60,
            nutritionFoodKg: 0.6,
          },
        },
      },
      review: {
        hnp: {
          scenario: { totalWater: 1.4, electrolytes: 4, humanCalories: 2200, protein: 80, foodKg: 1.1 },
          meals: [], servings: 0, consumed: 0, days: [],
        },
      },
    };
    const livePlanHtml = renderHnpTab({}, { trip: seededTrip, tab: 'hnp' });
    t.assert(/1\.4 L planned/.test(livePlanHtml),
      'the Water row states the plan the planner now says, not the old 0.7 L seed');
    t.assert(!/0\.7 L logged/.test(livePlanHtml),
      '…and the seeded value is never printed as a log the user did not make');
    t.assert(/4 tabs planned/.test(livePlanHtml) && /2200 kcal planned/.test(livePlanHtml),
      '…with the same live read for electrolytes and calories');

    // (c) The row's own VOCABULARY — the audit behind the user report: rows
    //     arrived as bare names with one lumped weight, in first-seen category
    //     order, and a worn item counted into the pack. These assertions read the
    //     OUTPUT through stubs that answer the checklist's own seams, so deleting
    //     a seam's use turns one of them red instead of leaving source text green.
    const vocab = {
      _gpCatKey: (c) => String(c || 'Other'),
      _gpCatOfItem: (it) => (it && it.category) || 'Other',
      _gpCatLabel: (c) => String(c || 'Other'),
      _gpCatIcon: (c) => (c === 'Backpack' ? '🎒' : (c === 'Cook & Hydration' ? '🍳' : '📦')),
      _gpCatRank: (c) => (c === 'Backpack' ? -1 : (c === 'Cook & Hydration' ? 4 : 9)),
      _gpChecklistSubRank: () => 0,
      _gpCountsAs: (name) => (name === 'Worn Jacket' ? 'worn' : (name === 'Trail Snack' ? 'consumable' : 'carry')),
      _gpItemVisual: (it) => (it && it.emoji) || '📦',
      _gpGearRowWeight: (it) => Number(it && it.weight) || 0,
      _gpGetPackedState: () => ({}),
      _gpPackedKeySet: (map) => packedKeys(map),
      _gpGetUsedState: () => ({}),
    };
    const vocabList = [
      { name: 'Packed Filter', category: 'Cook & Hydration', weight: 90, emoji: '💧' },
      { name: 'Trail Snack', category: 'Cook & Hydration', weight: 60, emoji: '🍫' },
      { name: 'Worn Jacket', category: 'Backpack', weight: 300, emoji: '🧥' },
    ];
    const vocabHtml = renderGearTab(vocab, {
      trip: { id: 't7', totalList: vocabList, missionParams: { totalList: vocabList } },
      tab: 'gear',
    });
    t.assert(vocabHtml.indexOf('Backpack') !== -1
      && vocabHtml.indexOf('Backpack') < vocabHtml.indexOf('Cook &amp; Hydration'),
      'categories come out in the CHECKLIST\'s order (Backpack first), not first-seen order');
    t.assert(/jfd-gear-role--worn/.test(rowFor(vocabHtml, 'Worn Jacket')),
      'a worn row states it is worn — the checklist\'s own Carry/Worn/Consumable badge');
    t.assert(/jfd-gear-role--cons/.test(rowFor(vocabHtml, 'Trail Snack')),
      '…a consumable row states that');
    t.assert(/jfd-gear-role--carry/.test(rowFor(vocabHtml, 'Packed Filter')),
      '…and an ordinary row names carry, so all three states are always said in words');
    t.assert(/150 g packed/.test(vocabHtml) && /300 g worn/.test(vocabHtml),
      'the chip splits carried from worn — worn gear is ON you, not in the bag');
    t.assert(!/450 g/.test(vocabHtml),
      '…and never adds the two back into the old single total');
    t.assert(/🧥/.test(rowFor(vocabHtml, 'Worn Jacket')),
      'each row carries the item glyph the checklist draws');
    t.assert(/jfd-gear-cat-ico/.test(vocabHtml),
      '…and each category header carries its taxonomy glyph');
  });

  await tester.group('summary weather + hydration: the plan forecast loads and each metric is stated once', (t) => {
    // User report: the Weather Reality card was three dashes over a finished trip
    // ("the forecast is missing") and the Hydration card printed every number
    // twice (reality rows, then a plan → reality block). The archive writes the
    // forecast FLAT (`weather.tempLow/tempHigh`) and per day (`weather.days`), not
    // as `weather.current`, which is the only shape the card used to read.
    const trip = {
      name: 'Weather Trip', activity: 'hike', locationName: 'Sierra',
      missionParams: {
        weather: { tempLow: 4, tempHigh: 18, days: [{ condition: 'Clear', low: 3, high: 17 }] },
      },
      days: {
        D0: { distance: 12, waterConsumed: 1, electrolytes: 2, nutritionCalories: 2600, nutritionProtein: 80, nutritionFoodKg: 0.6 },
      },
      review: { hnp: { scenario: { totalWater: 1.2, electrolytes: 2, totalCalories: 2900, foodKg: 0.7, protein: 90 } } },
    };
    const sb = buildSandbox({ globals: { globalIsPluginEnabled: function () { return true; } } });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    // The resolver itself: the ONE place a plan forecast is read.
    const wx = sb._jfWeatherForDay(trip, trip.missionParams, {}, 'D0');
    t.assert(wx.hiP === 17 && wx.loP === 3 && wx.condP === 'Clear',
      'the per-day plan forecast is read (got ' + JSON.stringify(wx) + ')');
    const flat = sb._jfWeatherForDay({ weather: { tempLow: 4, tempHigh: 18, condition: 'Cloudy' } }, {}, {}, 'D0');
    t.assert(flat.loP === 4 && flat.hiP === 18 && flat.condP === 'Cloudy',
      '…and so are the flat trip-level fields the archive also writes');

    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'journal' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Weather Reality') !== -1 && html.indexOf('17\u00b0C') !== -1
      && html.indexOf('3\u00b0C') !== -1 && html.indexOf('Clear') !== -1,
      'the card prints the forecast instead of three dashes');
    t.assert(/dsc-val">-- /.test(html) === false, 'no date-less placeholder value survives in the card');

    // One row per metric: the plain duplicate is gone, the plan → reality row stays.
    t.assert(html.indexOf('<span class="dsc-lbl">\uD83E\uDD64 Water</span>') === -1,
      'the Hydration card no longer repeats Water as a second, plain row');
    t.assert(html.indexOf('1.2 \u2192 1 L') !== -1,
      'Water states plan → reality on one row (got the card without it)');
    const planRows = (html.match(/plan \u2192 reality/g) || []).length;
    t.assert(planRows === 5,
      'all five metrics carry their plan → reality row exactly once (got ' + planRows + ')');
    t.assert(html.indexOf('2,900') === -1 && html.indexOf('2900 \u2192 2600 kcal') !== -1,
      'calories compare the plan with the logged figure on the same row');

    // Empty state: a day with neither a forecast nor a log says so, instead of
    // printing three dashes the reader has to interpret.
    const sbNone = buildSandbox({ globals: { globalIsPluginEnabled: function () { return true; } } });
    vm.runInContext(stripEsm(summaryWidgetSrc), sbNone);
  vm.runInContext(stripEsm(mjsSrc), sbNone);
    const slotNone = buildMockSlot();
    sbNone.window.mountJournalFull(slotNone, {
      mode: 'summary', readOnly: true,
      trip: { name: 'Blank', activity: 'hike', days: { D0: { distance: 3 } } },
      tab: 'journal',
    });
    t.assert(/No forecast or logged weather/.test(slotNone._innerHTML),
      'a day with no weather at all states that plainly');
  });

  await tester.group('journal plugin disabled → companion renders nothing', (t) => {
    // User request: the Trip Journal Companion (live editing surface) is the
    // journal plugin's surface — with the plugin disabled it must not render
    // (globalIsPluginEnabled('journal') false or plugin_journal=false).
    const sbOff = buildSandbox({
      localStorage: { plugin_journal: 'false' },
    });
    Object.assign(sbOff.window, IMPORT_STUBS);
    vm.runInContext(stripEsm(summaryWidgetSrc), sbOff);
  vm.runInContext(stripEsm(mjsSrc), sbOff);
    const slot = buildMockSlot();
    sbOff.window.mountJournalFull(slot);
    t.assert(slot._innerHTML === '', 'plugin off (storage): companion renders empty');

    const sbOffFn = buildSandbox({
      globals: { globalIsPluginEnabled: function (id) { return id !== 'journal'; } },
    });
    Object.assign(sbOffFn.window, IMPORT_STUBS);
    vm.runInContext(stripEsm(summaryWidgetSrc), sbOffFn);
  vm.runInContext(stripEsm(mjsSrc), sbOffFn);
    const slot2 = buildMockSlot();
    sbOffFn.window.mountJournalFull(slot2);
    t.assert(slot2._innerHTML === '', 'plugin off (globalIsPluginEnabled): companion renders empty');
  });

  await tester.group('journal plugin disabled → historical Trip Details render WITHOUT the Journal tab', (t) => {
    // User request: Trip Details must not show a Journal tab when the
    // journal plugin is disabled — the archived trip still shows its
    // Briefing / Gear Packed tabs, but the per-day journal surface is gone.
    const trip = {
      name: 'Sierra Traverse',
      activity: 'hike',
      locationName: 'Sierra Nevada',
      days: { D1: { distance: 12, notes: 'Great day' } },
    };
    const sbOff = buildSandbox({
      globals: { globalIsPluginEnabled: function (id) { return id !== 'journal'; } },
    });
    Object.assign(sbOff.window, IMPORT_STUBS);
    vm.runInContext(stripEsm(summaryWidgetSrc), sbOff);
  vm.runInContext(stripEsm(mjsSrc), sbOff);
    const slot = buildMockSlot();
    sbOff.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip });
    t.assert(slot._innerHTML.indexOf('jf-trip-summary') !== -1,
      'plugin off: historical Trip Details still render');
    t.assert(slot._innerHTML.indexOf('jfd-tabs') !== -1
      && slot._innerHTML.indexOf('data-jfd-tab="briefing"') !== -1
      && slot._innerHTML.indexOf('data-jfd-tab="timeline"') !== -1
      && slot._innerHTML.indexOf('data-jfd-tab="gear"') !== -1,
      'plugin off: Briefing + Timeline + Gear Packed tabs render');
    t.assert(slot._innerHTML.indexOf('data-jfd-tab="journal"') === -1,
      'plugin off: NO Journal tab in Trip Details');
    // The Timeline tab is a core summary view (it does not belong to a plugin)
    // and its host is mounted even before the Active Trip bridge is present.
    const tlSlot = buildMockSlot();
    sbOff.window.mountJournalFull(tlSlot, { mode: 'summary', readOnly: true, trip, tab: 'timeline' });
    t.assert(tlSlot._innerHTML.indexOf('jfs-timeline-host') !== -1,
      'Timeline tab renders its log host');
    // FINISHED-trip log shows every row inline (user request 2026-11-20: "if
    // timeline shown in the summary we need to show everything, without the
    // earlier entries collapsed"): the mount asks the renderer to expand.
    const tlOpts = [];
    sbOff.window.atRenderBriefingTimeline = function (panel, draft, cs, opts) { tlOpts.push(opts || {}); };
    const tlSlot2 = buildMockSlot();
    sbOff.window.mountJournalFull(tlSlot2, { mode: 'summary', readOnly: true, trip, tab: 'timeline' });
    t.assert(tlOpts.length === 1 && tlOpts[0].expandEarlier === true && tlOpts[0].hideChecks === true,
      'the summary timeline asks for expanded history (got ' + JSON.stringify(tlOpts[0] || null) + ')');
    // …and it asks for a READ-ONLY log (user report 2026-11-27: "if we are
    // showing this in the summary, this should be read only"): a finished
    // trip's record must not offer log / check-in presses.
    t.assert(tlOpts[0].readOnly === true,
      'the summary timeline is rendered read-only (got ' + JSON.stringify(tlOpts[0] || null) + ')');
    // NOTE: assert on the pill BUTTON markup (data-jfs-day), not the
    // jfs-day-pills class — that class name also appears inside the
    // injected print stylesheet (JF_PRINT_CSS), which made the old
    // assertion a false positive.
    t.assert(slot._innerHTML.indexOf('data-jfs-day') === -1,
      'plugin off: no per-day journal pills render');

    // Plugin ON: the Journal tab is present again.
    const sbOn = buildSandbox({
      globals: { globalIsPluginEnabled: function () { return true; } },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sbOn);
  vm.runInContext(stripEsm(mjsSrc), sbOn);
    const slotOn = buildMockSlot();
    sbOn.window.mountJournalFull(slotOn, { mode: 'summary', readOnly: true, trip });
    t.assert(slotOn._innerHTML.indexOf('data-jfd-tab="journal"') !== -1,
      'plugin on: Journal tab present in Trip Details');

    // Fallback path: globalIsPluginEnabled NOT loaded yet (early mount / race)
    // — the plugin_journal storage flag must still hide the Journal tab.
    const sbStore = buildSandbox({
      localStorage: { plugin_journal: 'false' },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sbStore);
  vm.runInContext(stripEsm(mjsSrc), sbStore);
    const slotStore = buildMockSlot();
    sbStore.window.mountJournalFull(slotStore, { mode: 'summary', readOnly: true, trip });
    t.assert(slotStore._innerHTML.indexOf('jf-trip-summary') !== -1
      && slotStore._innerHTML.indexOf('data-jfd-tab="briefing"') !== -1,
      'plugin off (storage fallback): Trip Details still render with Briefing');
    t.assert(slotStore._innerHTML.indexOf('data-jfd-tab="journal"') === -1
      && slotStore._innerHTML.indexOf('data-jfs-day') === -1,
      'plugin off (storage fallback): NO Journal tab, no per-day journal pills');
  });

  await tester.group('mount renders companion inspector with readiness bar, jump tags, stats, and focus CTA', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot);

    t.assert(slot._innerHTML.indexOf('Trip Journal Companion') !== -1, 'renders Trip Journal Companion title');
    t.assert(slot._innerHTML.indexOf('Day Readiness') !== -1, 'renders readiness progress bar');
    t.assert(slot._innerHTML.indexOf('jf-section-pills') !== -1, 'renders chromatic quick-jump section tags');
    t.assert(slot._innerHTML.indexOf('Active Day Synthesis') !== -1, 'renders active day synthesis stats grid');
    // User request: the companion's "Focus Full Journal on Canvas" button was
    // removed (the summary view's Focus button was removed earlier) — the
    // canvas journal stays reachable via the section jump tags.
    t.assert(slot._innerHTML.indexOf('Focus Full Journal on Canvas') === -1
      && slot._innerHTML.indexOf('data-jf-action="focus-canvas"') === -1,
      'Focus Full Journal on Canvas button is gone from the companion view');
    t.assert(slot._innerHTML.indexOf('Copy to Clipboard') !== -1, 'renders Copy summary CTA button');
  });

  await tester.group('mountJournalFull: mode === summary renders read-only summary inspector view', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary' });

    t.assert(slot._innerHTML.indexOf('jf-trip-summary') !== -1, 'renders summary view container');
    t.assert(slot._innerHTML.indexOf('drawer-hero-card') !== -1, 'renders hero photo card');
    t.assert(slot._innerHTML.indexOf('jfs-day-pills') !== -1, 'renders day pills');
    // User request: live days are stored D0-first but shown 1-based — the
    // first day pill reads "Day 1" while its data-day key stays "D0".
    t.assert(slot._innerHTML.indexOf('data-jfs-day="D0"') !== -1
      && slot._innerHTML.indexOf('>Day 1') !== -1
      && slot._innerHTML.indexOf('Day 0') === -1,
      'live D0-space day pills label 1-based (first day = Day 1) without renaming keys');
    // User request: nutrition joins the hydration plan — the summary drawer
    // carries a Nutrition row alongside the Hydration Log.
    // 🍽 carries its U+FE0F selector (text-default codepoint; see
    // `npm run audit:emoji-presentation`).
    t.assert(slot._innerHTML.indexOf('🍽️ Nutrition') !== -1,
      'companion summary renders the Nutrition row');
    t.assert(slot._innerHTML.indexOf('Morale & Sleep') !== -1, 'renders Morale & Sleep section');
    t.assert(slot._innerHTML.indexOf('Movement & Trail') !== -1, 'renders Movement & Trail section');
    t.assert(slot._innerHTML.indexOf('Gear & Pack Delta') !== -1, 'renders Gear & Pack Delta section');
    t.assert(slot._innerHTML.indexOf('Weather Reality') !== -1, 'renders Weather Reality section');
    // User request: the footer's second Copy CTA (the drawer header already
    // copies the same text) is replaced by "Plan similar trip".
    // A LIVE summary belongs to the trip the user is on, so it must not offer
    // to plan another underneath it (user request). The CTA on a past trip is
    // covered by the historical-trip groups ("Plan similar trip: seeds …").
    t.assert(slot._innerHTML.indexOf('data-jfs-action="plan-similar"') === -1
      && slot._innerHTML.indexOf('Plan similar trip') === -1,
      'a live summary hides the Plan similar trip CTA');
    t.assert(slot._innerHTML.indexOf('data-jfs-action="copy-summary"') === -1,
      'the duplicate footer Copy CTA is retired (the drawer header still copies)');
    t.assert(slot._innerHTML.indexOf('Edit Trip Log') !== -1 || slot._innerHTML.indexOf('Edit') !== -1, 'renders Edit Trip CTA button');
  });

  await tester.group('summary view parity: moments-first order + plugin gating + moment meta', (t) => {
    // Same section model as the editor (user request): the read-only summary
    // drawer starts with Highlights & Moments and gates the Weather / Gear
    // Reality cards behind their plugins.
    const trip = {
      name: 'Parity Trip', activity: 'hike', locationName: 'Sierra',
      days: {
        D1: {
          moments: [{ time: '09:00', text: 'Summit', location: 'Yosemite', date: '7/14' }],
          rating: 4, mood: 'Stoked', distance: 12, actualMaxTemp: 21,
        },
      },
    };
    const sb = buildSandbox({ globals: { globalIsPluginEnabled: function () { return true; } } });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'journal' });
    const html = slot._innerHTML;
    const momIdx = html.indexOf('Highlights & Notes');
    const vibeIdx = html.indexOf('Morale & Sleep');
    t.assert(momIdx !== -1 && vibeIdx !== -1 && momIdx < vibeIdx,
      'Highlights & Moments renders BEFORE Morale & Sleep (moments-first)');
    t.assert(html.indexOf('moment-meta') !== -1
      && html.indexOf('Yosemite') !== -1 && html.indexOf('7/14') !== -1,
      'summary moment rows show stored location + date meta');
    t.assert(html.indexOf('Weather Reality') !== -1, 'weather plugin on: Weather Reality card renders');
    t.assert(html.indexOf('Gear & Pack Delta') !== -1, 'gear plugin on: Gear Reality card renders');

    // Weather plugin disabled → the summary drawer's Weather card is gone.
    const sbNoWx = buildSandbox({
      globals: { globalIsPluginEnabled: function (id) { return id !== 'weather'; } },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sbNoWx);
  vm.runInContext(stripEsm(mjsSrc), sbNoWx);
    const slotNoWx = buildMockSlot();
    sbNoWx.window.mountJournalFull(slotNoWx, { mode: 'summary', readOnly: true, trip, tab: 'journal' });
    t.assert(slotNoWx._innerHTML.indexOf('Weather Reality') === -1,
      'weather plugin off: no Weather Reality card in the summary drawer');
    t.assert(slotNoWx._innerHTML.indexOf('Highlights & Notes') !== -1,
      'weather plugin off: moments card still leads the summary drawer');
  });

  await tester.group('summary visual upgrade: stats strip + collapsible sections + lunar + export/share everywhere', (t) => {
    // Live (non-historical) summary: stats strip, collapsible section heads,
    // Export PDF + Share CTAs, lunar phase row on the briefing tab.
    const sb = buildSandbox({
      globals: {
        globalIsPluginEnabled: function () { return true; },
        atComputeLunarPhase: function () { return { phaseName: 'Waxing Gibbous', illumination: 82 }; },
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true });
    const html = slot._innerHTML;
    t.assert(html.indexOf('jfs-stats-strip') !== -1, 'summary renders the stats strip');
    t.assert(html.indexOf('jfs-stat-tile') !== -1, 'stats strip renders stat tiles');
    t.assert(html.indexOf('data-jfs-collapse') !== -1, 'read-only sections are collapsible (toggle on each head)');
    t.assert(html.indexOf('dsc-chev') !== -1, 'section heads carry a chevron affordance');
    t.assert(html.indexOf('data-jfs-action="export-pdf"') !== -1,
      'Export PDF is available for a LIVE summary too (not only archived trips)');
    // User request (2026-09): the standalone Export Journal + Share buttons
    // were removed — Export PDF is the single export path.
    t.assert(html.indexOf('data-jfs-action="share-summary"') === -1,
      'Share CTA is REMOVED from the summary');
    t.assert(html.indexOf('data-jfs-action="export-journal"') === -1,
      'Export Journal button is REMOVED from the summary');

    // Archived trip + lunar snapshot embedded at finish → briefing tab shows it.
    const trip = {
      name: 'Lunar Trip', activity: 'hike', locationName: 'Sierra',
      missionParams: { startDate: '2026-04-10T06:00' },
      lunarPhase: { phaseName: 'Waning Crescent', illumination: 12 },
      days: { D1: {} },
    };
    const sb2 = buildSandbox({ globals: { globalIsPluginEnabled: function () { return true; } } });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb2);
  vm.runInContext(stripEsm(mjsSrc), sb2);
    const slot2 = buildMockSlot();
    sb2.window.mountJournalFull(slot2, { mode: 'summary', readOnly: true, trip, tab: 'briefing' });
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('Waning Crescent') !== -1 && html2.indexOf('12% illum') !== -1,
      'briefing tab renders the archived lunar phase + illumination');
  });

  await tester.group('summary hero: an unnamed trip is never titled with a made-up place', (t) => {
    // Audit C1 / J9: the hero fell back to a hardcoded 'Sierra High Route', so a
    // trip the user never named read as a route they may never have walked. The
    // fallback is now the generic journal title.
    const sb = buildSandbox({
      localStorage: {
        td_active_trip_journal: JSON.stringify({ activeDay: 'D0', days: { D0: { notes: 'Quiet ridge walk' } } }),
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true });
    t.assert(slot._innerHTML.indexOf('Sierra High Route') === -1,
      'no hardcoded place name leaks into the summary hero');
    // The fallback is still GENERIC, and it is now the short one: the hero shows
    // the trip's own name when the record has one (user request: a finished trip
    // read "Trip Journal" instead of the trip), so the nameless case must not
    // borrow the journal tool's title.
    t.assert(slot._innerHTML.indexOf('<h4>Trip</h4>') !== -1,
      'the honest generic title stands in for the missing name');
    t.assert(slot._innerHTML.indexOf('Read-Only Summary') === -1,
      'the kicker no longer claims a read-only surface the card made editable');
  });

  await tester.group('mountJournalFull: mode === edit renders editable form with save & cancel', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'edit' });

    t.assert(slot._innerHTML.indexOf('jfs-edit-mode') !== -1, 'renders edit mode container');
    t.assert(slot._innerHTML.indexOf('Edit Trip Log') !== -1, 'renders Edit Trip Log header');
    t.assert(slot._innerHTML.indexOf('Save Changes') !== -1, 'renders Save Changes button');
    t.assert(slot._innerHTML.indexOf('Cancel') !== -1, 'renders Cancel button');
  });

  await tester.group('trip details audit: hero pills + per-plugin briefing sections', (t) => {
    const sb = buildSandbox({
      globals: {
        globalIsPluginEnabled: function () { return true; },
        atComputeLunarPhase: function () { return { phaseName: 'Waxing Gibbous', illumination: 82 }; },
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    const trip = {
      name: 'Sierra Loop',
      activity: 'hike',
      locationName: 'Sierra Nevada',
      distance: 42,
      score: 78,
      missionParams: {
        startDate: '2026-04-10T06:00',
        origin: 'Granada',
        destination: 'Capileira',
        weather: {
          current: { condition: 'Sunny', temp: 21, wind: 12, rain: 5 },
          advisories: [
            { icon: '🚩', label: 'Heatwave midday', severity: 'high' },
            { icon: '💡', label: 'Morning breeze', severity: 'low' },
          ],
        },
        celestialEvents: [{ name: 'Full Moon', date: '2026-04-13', icon: '🌕' }],
        // Pitch snapshot persisted at finish → the Pitch Guide card renders it.
        pitch: { score: 88, temp: 21, wind: 12, rain: 5, recommendedDeparture: '2026-04-10T07:30' },
      },
      days: {
        D1: { predictedCondition: 'Sunny', predictedMinTemp: '4', predictedMaxTemp: '19' },
        D2: { predictedCondition: 'Cloudy', predictedMinTemp: '6', predictedMaxTemp: '17' },
      },
    };
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'briefing' });
    const html = slot._innerHTML;
    // Hero pills: route, distance, days, score chips on the drawer hero.
    t.assert(html.indexOf('drawer-hero-pills') !== -1, 'hero renders the pills row');
    t.assert(html.indexOf('Granada → Capileira') !== -1, 'hero pill shows the route start → destination');
    t.assert(html.indexOf('42 km') !== -1, 'hero pill shows the distance');

    // ── Trip Details audit (user reports, 2026-11-01) ───────────────────
    // (a) The distance pill is ROUNDED. The record can carry a raw float and
    //     the hero printed all of it ("📏 18.029156029519324 km").
    const slotFloat = buildMockSlot();
    sb.window.mountJournalFull(slotFloat, {
      mode: 'summary', readOnly: true, tab: 'briefing',
      trip: Object.assign({}, trip, { distance: 18.029156029519324 }),
    });
    const htmlFloat = slotFloat._innerHTML;
    t.assert(htmlFloat.indexOf('18 km') !== -1 && htmlFloat.indexOf('18.029156029519324') === -1,
      'the hero distance pill is rounded to one decimal, not the raw record float');

    // (b) The CREW row leads with the trip's owner. The archived field is
    //     written in collection order, so a companion added later sorted ahead
    //     of the member who owns the trip. `__self__` is the one fixed id.
    const crewChips = sb._jfCrewChips('prt-1,__self__').chips;
    t.assert(crewChips.indexOf('>You<') !== -1 && crewChips.indexOf('>You<') < crewChips.indexOf('prt-1'),
      'the owner sorts ahead of a companion, whoever was collected first');
    t.assert(sb._jfCrewChips('prt-1').chips.indexOf('prt-1') !== -1,
      'a crew of one still renders (the sort is stable, not a filter)');

    // (c) The Route tab reads the plan where the archive actually keeps it: the
    //     finished entry carries `missionParams`, and the tab only looked for
    //     `trip.waypoints` — so a loaded route reported "No route recorded".
    const slotRoute = buildMockSlot();
    sb.window.mountJournalFull(slotRoute, {
      mode: 'summary', readOnly: true, tab: 'route',
      trip: Object.assign({}, trip, {
        missionParams: Object.assign({}, trip.missionParams, {
          waypoints: [
            { name: 'Granada', lat: 37.17, lng: -3.6 },
            { name: 'Capileira', lat: 36.96, lng: -3.36 },
          ],
        }),
      }),
    });
    const routeHtml = slotRoute._innerHTML;
    t.assert(routeHtml.indexOf('No route recorded') === -1,
      'a route carried under missionParams renders instead of "No route recorded"');
    t.assert(routeHtml.indexOf('Granada') !== -1 && routeHtml.indexOf('Capileira') !== -1,
      'and the tab lists the stops it found');
    t.assert(html.indexOf('2 days') !== -1, 'hero pill shows the day count');
    // ONE score, one place (user request: "remove duplicated data"): the hero's
    // badge states it, and the pill row no longer repeats the same number.
    t.assert(html.indexOf('jfd-hero-score') !== -1 && html.indexOf('jfd-hero-pill-score') === -1,
      'the trip score is stated once, in the hero badge');
    // Trip Insight: score verdict + serious (high) hazard only.
    t.assert(html.indexOf('Trip Insight') !== -1, 'insights section renders');
    t.assert(html.indexOf('78/100') !== -1, 'trip insight shows the score');
    t.assert(html.indexOf('Heatwave midday') !== -1, 'trip insight lists the serious hazard');
    // Forecast by Day: per-day predicted min/max + condition with color
    // grading + icons (user request). Each day renders two graded chips
    // (low → high), a condition icon, and the actual/logged tag semantics.
    t.assert(html.indexOf('Forecast by Day') !== -1, 'forecast section renders');
    t.assert(html.indexOf('jfc-day-row') !== -1, 'each forecast day is a structured row');
    t.assert(html.indexOf('4°') !== -1 && html.indexOf('19°') !== -1 && html.indexOf('jfc-temp-arrow') !== -1,
      'day 1 shows the graded 4° → 19° min/max range');
    t.assert(html.indexOf('6°') !== -1 && html.indexOf('17°') !== -1,
      'day 2 shows the graded 6° → 17° min/max range');
    t.assert(html.indexOf('☀️') !== -1 && html.indexOf('Sunny') !== -1, 'day 1 condition carries the sunny icon');
    t.assert(html.indexOf('☁️') !== -1 && html.indexOf('Cloudy') !== -1, 'day 2 condition carries the cloudy icon');
    t.assert(html.indexOf('jfc-temp-chip') !== -1 && html.indexOf('style="color:rgb(') !== -1,
      'temperature chips are colour-graded per degree');
    // A day archived with a CONDITION but no temperatures states the condition
    // only. The card used to print "--° → --°" for it — two dashes dressed as a
    // measurement (user report: "fix this … --° → --°").
    const condOnly = Object.assign({}, trip, { days: { D1: { predictedCondition: 'Mixed' } } });
    const condSlot = buildMockSlot();
    sb.window.mountJournalFull(condSlot, {
      mode: 'summary', readOnly: true, trip: condOnly, tab: 'briefing'
    });
    const condHtml = condSlot._innerHTML;
    t.assert(condHtml.indexOf('jfc-day-row') !== -1 && condHtml.indexOf('Mixed') !== -1,
      'a condition-only day still states that condition');
    t.assert(condHtml.indexOf('--°') === -1 && condHtml.indexOf('jfc-temp-muted') === -1
      && condHtml.indexOf('jfc-temp-chip') === -1,
      'and states no range it does not know — no "--° → --°" placeholder, no empty chips');
    // Celestial Outlook: stored events render.
    t.assert(html.indexOf('Celestial Outlook') !== -1, 'celestial section renders when events are stored');
    t.assert(html.indexOf('Full Moon') !== -1, 'celestial section lists the stored event');
    // Pitch Guide: condensed two-line summary — score + best-depart chips on
    // line one, weather factors in ONE chip row (user request).
    t.assert(html.indexOf('Pitch Guide') !== -1, 'pitch section renders');
    t.assert(html.indexOf('jfc-pitch-score') !== -1 && html.indexOf('/100') !== -1 && html.indexOf('88') !== -1,
      'pitch summary shows the stored score chip');
    t.assert(html.indexOf('Best depart') !== -1 && html.indexOf('jfc-pitch-depart') !== -1,
      'pitch summary shows the recommended-departure chip');
    t.assert(html.indexOf('jfc-cond-row') !== -1 && html.indexOf('jfc-cond-chip') !== -1,
      'pitch weather factors are condensed to one chip row');
    t.assert(html.indexOf('⛺ Pitch Score</span>') === -1 && html.indexOf('Pitch Score') === -1,
      'the old separate pitch rows are gone (condensed summary)');
  });

  await tester.group('trip details: a loaded route fills the Route tab with its line, climb and profile', (t) => {
    // User request 2026-11-20: "if we had a loaded route we could show way more
    // info here. including the elevation profile, map with the route etc". An
    // imported route lives in the saved-route store; the record keeps only its
    // routeId, so the tab used to print a start and a distance over it.
    const savedRoute = {
      id: 'r-loaded',
      name: 'Griffith Loop',
      distance: 14.4,
      waypoints: [
        { name: 'Trailhead', lat: 34.13, lon: -118.29 },
        { name: 'Summit', lat: 34.16, lon: -118.31 },
      ],
      routeFeature: {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          // [lon, lat, elev] — 120 → 320 → 640 → 410 m.
          coordinates: [[-118.29, 34.13, 120], [-118.30, 34.14, 320], [-118.31, 34.15, 640], [-118.31, 34.16, 410]],
        },
      },
    };
    const sb = buildSandbox({ localStorage: { td_saved_routes: JSON.stringify([savedRoute]) } });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
    vm.runInContext(stripEsm(mjsSrc), sb);
    // The real store + resolver the widget reads at runtime (localStorage-backed).
    vm.runInContext(stripEsm(fs.readFileSync(path.join(__dirname, '../../../js/route-ui-helpers.mjs'), 'utf8')), sb);
    const trip = {
      name: 'Loaded Ridge',
      days: { D1: {} },
      missionParams: {
        origin: 'Start',
        originLat: 34.13,
        originLon: -118.29,
        routeId: 'r-loaded',
        durationDays: 1,
      },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'route' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Griffith Loop') !== -1, 'the loaded route is named');
    t.assert(html.indexOf('jfd-elev') !== -1,
      'the elevation profile is drawn (got ' + html.slice(0, 240) + ')');
    t.assert(html.indexOf('Ascent') !== -1 && html.indexOf('520 m') !== -1,
      'the climb is summed from the track elevations (got ' + ((html.match(/Ascent[\s\S]{0,80}/) || [''])[0]) + ')');
    t.assert(html.indexOf('Highest point') !== -1 && html.indexOf('640 m') !== -1,
      'the high point is the track maximum');
    t.assert(html.indexOf('14.4') !== -1, 'the track distance is stated, not the stop-to-stop line');
    t.assert(html.indexOf('Start</span><span class="jfd-val">Start') === -1,
      'the duplicated "Start / Start" row is gone');
    t.assert(html.indexOf('Trailhead') !== -1 && html.indexOf('Summit') !== -1,
      'and the loaded stops are listed');
  });

  await tester.group('trip details: the Route tab reads like a watch — stats, map, profile, splits', (t) => {
    // User request 2026-11-27: "we need a map of the route, and a graph of the
    // elevation and similar info" — the tab carried a line, a profile and a
    // distance, but nothing that answered "how far, how long, how fast, how much
    // climbing", and no per-kilometre read at all.
    const savedRoute = {
      id: 'r-split',
      name: 'Split Loop',
      distance: 6.45,
      waypoints: [
        { name: 'Trailhead', lat: 34.13, lon: -118.29 },
        { name: 'Finish', lat: 34.16, lon: -118.31 },
      ],
      routeFeature: {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          // [lon, lat, elev] — climbs, drops and climbs again, so every split
          // row has both a gain and a drop to report.
          coordinates: [
            [-118.29, 34.13, 100], [-118.295, 34.135, 160], [-118.30, 34.14, 100],
            [-118.305, 34.145, 170], [-118.31, 34.15, 110], [-118.305, 34.155, 180],
            [-118.31, 34.16, 120],
          ],
        },
      },
    };
    const sb = buildSandbox({ localStorage: { td_saved_routes: JSON.stringify([savedRoute]) } });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
    vm.runInContext(stripEsm(mjsSrc), sb);
    vm.runInContext(stripEsm(fs.readFileSync(path.join(__dirname, '../../../js/route-ui-helpers.mjs'), 'utf8')), sb);
    const trip = {
      name: 'Split Ridge',
      // 27:12 of recorded moving time, the way the journal logs it (hours).
      days: { D1: { movingTime: 0.45333 } },
      missionParams: {
        origin: 'Start', originLat: 34.13, originLon: -118.29,
        routeId: 'r-split', durationDays: 1,
      },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'route' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('jfd-route-stats') !== -1, 'the stat strip is rendered');
    t.assert(html.indexOf('6.45') !== -1, 'the distance the route measured is stated');
    t.assert(html.indexOf('27:12') !== -1,
      'the moving time the journal logged is a clock, not hours (got ' + ((html.match(/jfd-rs[\s\S]{0,160}/) || [''])[0].slice(0, 160)) + ')');
    t.assert(html.indexOf('4:13') !== -1, 'the pace follows from that pair (27:12 over 6.45 km)');
    t.assert(html.indexOf('Elevation') !== -1, 'the climb has a chip');
    t.assert(html.indexOf('jfd-elev') !== -1, 'the elevation graph is still drawn');
    t.assert(html.indexOf('jfd-splits') !== -1, 'the split table is rendered');
    t.assert(html.indexOf('>0.45<') !== -1, 'the last partial kilometre is labelled by its width');
    t.assert(html.indexOf('<th scope="col">Pace') === -1,
      'no pace column: nothing timed a kilometre, so the table does not pretend to know');
    t.assert(html.indexOf('Per-kilometre pace needs a recorded track') !== -1,
      'and the note says why the pace column is missing');
  });

  await tester.group('trip details: per-day Briefing tabs narrow forecast + Day Detail facts', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const base = {
      name: 'Granada Traverse',
      activity: 'hike',
      locationName: 'Sierra Nevada',
      missionParams: { startDate: '2026-09-06T08:00', durationDays: 2, origin: 'Granada', destination: 'Capileira' },
      days: {
        D1: { predictedCondition: 'Sunny', predictedMinTemp: '4', predictedMaxTemp: '19', distance: 18, movingTime: 6 },
        D2: { predictedCondition: 'Rainy', predictedMinTemp: '6', predictedMaxTemp: '17', distance: 12, movingTime: 5 },
      },
    };
    // Default (no briefDay) keeps the ALL-days view.
    const allSlot = buildMockSlot();
    sb.window.mountJournalFull(allSlot, { mode: 'summary', readOnly: true, trip: base, tab: 'briefing' });
    const allHtml = allSlot._innerHTML;
    t.assert(allHtml.indexOf('data-jfd-bday') !== -1, 'briefing renders the per-day tab pills');
    t.assert(allHtml.indexOf('4°') !== -1 && allHtml.indexOf('19°') !== -1
      && allHtml.indexOf('6°') !== -1 && allHtml.indexOf('17°') !== -1,
      'default view still shows every day forecast');
    // Narrow to D2 → only D2 forecast + Day Detail card.
    const d2Slot = buildMockSlot();
    sb.window.mountJournalFull(d2Slot, { mode: 'summary', readOnly: true, trip: base, tab: 'briefing', briefDay: 'D2' });
    const d2Html = d2Slot._innerHTML;
    t.assert(d2Html.indexOf('17°') !== -1 && d2Html.indexOf('6°') !== -1,
      'narrowed tab shows the selected day min/max');
    t.assert(d2Html.indexOf('19°') === -1, 'narrowed tab hides the other day forecast');
    t.assert(d2Html.indexOf('Day Detail') !== -1 && d2Html.indexOf('12 km') !== -1 && d2Html.indexOf('5 h') !== -1,
      'Day Detail card carries that day distance + duration');
    t.assert(d2Html.indexOf('data-jfd-bday="__all"') !== -1, 'an All pill returns to the full view');
  });

  await tester.group('trip details: day-tab row renders below the main tabs for multi-day trips', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const multi = {
      name: 'Granada Traverse',
      missionParams: { origin: 'Granada', destination: 'Capileira', durationDays: 3 },
      days: { D1: { predictedMinTemp: '4' }, D2: { predictedMinTemp: '6' }, D3: { predictedMinTemp: '8' } },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip: multi, tab: 'briefing' });
    const html = slot._innerHTML;
    // The day tabs sit directly BELOW the main Briefing/Gear/Journal bar.
    const tabsAt = html.indexOf('jfd-tabs');
    const dayTabsAt = html.indexOf('jfc-brief-pills');
    t.assert(tabsAt !== -1 && dayTabsAt !== -1 && dayTabsAt > tabsAt,
      'day-tab row renders below the main tab bar');
    t.assert(html.indexOf('data-jfd-bday="D3"') !== -1, 'every planned day gets a tab (padded to duration)');
    // A single-day trip exposes no day tabs.
    const single = { name: 'Quick Loop', missionParams: { origin: 'X', durationDays: 1 }, days: { D1: {} } };
    const slot2 = buildMockSlot();
    sb.window.mountJournalFull(slot2, { mode: 'summary', readOnly: true, trip: single, tab: 'briefing' });
    t.assert(slot2._innerHTML.indexOf('jfc-brief-pills') === -1, 'single-day trip shows no day-tab row');
  });

  await tester.group('trip details: the RECORDED score wins over a weather-only derivation', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    // The weather block is deliberately benign (no wind, no rain, mild temp), so
    // `atComputeWeatherScore` would answer 100 — which is how a summary could
    // read "100/100 · Well dialed" over a trip whose own record carried 64. The
    // record is the trip's number; the derivation only stands in when the
    // record states none.
    const weather = { current: { condition: 'Sunny', temp: 20, wind: 5, rain: 0 } };
    const recorded = {
      name: 'Sierra Loop',
      missionParams: { origin: 'Granada', weather },
      weather,
      score: 64,
      days: { D1: {} },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip: recorded, tab: 'briefing' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('64/100') !== -1 && html.indexOf('64/100 · Some caution needed') !== -1,
      'the Trip Insight row states the recorded score and its verdict');
    t.assert(html.indexOf('100/100') === -1, 'the derivation cannot outrank the record');
    t.assert(html.indexOf('🎯 64</span>') !== -1,
      'the hero badge states the SAME recorded number (one score, two mentions)');

    // A prebuilt JournalView entry keeps the number under missionParams.
    const nested = {
      name: 'Capileira Out-and-Back',
      missionParams: { origin: 'Capileira', weather, score: 71 },
      weather,
      days: { D1: {} },
    };
    const slot2 = buildMockSlot();
    sb.window.mountJournalFull(slot2, { mode: 'summary', readOnly: true, trip: nested, tab: 'briefing' });
    t.assert(slot2._innerHTML.indexOf('71/100') !== -1,
      'a score recorded inside missionParams is read too (older entry shapes)');
  });

  await tester.group('trip details: demo weather is labelled on Trip Insight and earns no verdict', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
    vm.runInContext(stripEsm(mjsSrc), sb);
    // index-shell loads `js/trip-record.mjs`; load it so isDemo() is the real one.
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../../js/trip-record.mjs'), 'utf8'), sb);
    // User report 2026-11-20: "are those real or placeholders?" — a trip finished
    // while the app had no weather key archived DEMO conditions, and the card
    // stated "91/100 · Well dialed" over them as if they were the day's forecast.
    const demoWeather = { current: { condition: 'Rain', temp: 4, wind: 5, rain: 100, isDemo: true } };
    const demoTrip = {
      name: 'Demo Ridge',
      missionParams: { origin: 'Granada', weather: demoWeather },
      weather: demoWeather,
      score: 91,
      days: { D1: {} },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip: demoTrip, tab: 'briefing' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('91/100') !== -1, 'the recorded number still renders');
    t.assert(html.indexOf('Well dialed') === -1,
      'a demo payload never earns a verdict (the score widget keeps the same rule)');
    t.assert(html.indexOf('Sample weather') !== -1 && html.indexOf('demo data') !== -1,
      'instead the card says the conditions are demo data');
    t.assert(html.indexOf('91/100 · demo') !== -1, 'and the header chip is flagged too');

    // Live weather is unchanged: verdict present, no demo note.
    const liveWeather = { current: { condition: 'Rain', temp: 4, wind: 5, rain: 100 } };
    const liveTrip = {
      name: 'Live Ridge',
      missionParams: { origin: 'Granada', weather: liveWeather },
      weather: liveWeather,
      score: 91,
      days: { D1: {} },
    };
    const slot2 = buildMockSlot();
    sb.window.mountJournalFull(slot2, { mode: 'summary', readOnly: true, trip: liveTrip, tab: 'briefing' });
    t.assert(slot2._innerHTML.indexOf('91/100 · Well dialed') !== -1,
      'a live-weather trip keeps its verdict');
    t.assert(slot2._innerHTML.indexOf('Sample weather') === -1, 'and carries no demo note');
  });

  await tester.group('trip details: archived advisories feed the Trip Insight serious hazards', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    // logEntry.advisories (snapshotted at finish) is the preferred source.
    const trip = {
      name: 'Sierra Loop',
      missionParams: { origin: 'Granada' },
      score: 72,
      days: { D1: {}, D2: {} },
      advisories: [
        { title: 'High wind on the ridge', severity: 'high', icon: '🚩' },
        { title: 'Isolated storms', severity: 'med', icon: '🌧️' },
      ],
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'briefing' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('High wind on the ridge') !== -1, 'archived high-severity advisory renders');
    t.assert(html.indexOf('Isolated storms') === -1, 'med-severity advisory is not shown as serious');
  });

  await tester.group('trip details: the score comes from the FULL engine, and a stale total loses to its own rows', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    // index-shell loads `js/trip-record.mjs`; load it here so the sandbox uses
    // the same bridge the app does rather than the bootstrap fallback.
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../../js/trip-record.mjs'), 'utf8'), sb);
    // The reported trip: base 100, with real deductions for darkness, a missing
    // headlamp and tick season. The archive stored 100; the widget read 77.
    const rows = [
      { icon: '🌙', label: 'Night safety', val: 8, pct: 40 },
      { icon: '🔦', label: 'No headlamp', val: 10, pct: 50 },
      { icon: '🕷️', label: 'Tick season', val: 5, pct: 25 },
    ];
    const trip = {
      name: 'Ciudad Real Loop',
      missionParams: { origin: 'Ciudad Real' },
      weather: { current: { condition: 'Clear', temp: 21, wind: 4, rain: 0 } },
      score: 100,
      deductions: rows,
      days: { D1: {} },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'briefing' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('77/100') !== -1, 'Trip Insight states the number the rows reproduce');
    t.assert(html.indexOf('100/100') === -1, 'the stale stored total is not shown anywhere');
    t.assert(html.indexOf('🎯 77</span>') !== -1, 'the hero badge agrees with the card');

    // No record at all: the FULL engine answers (it knows darkness and gear),
    // where the weather half would have said 100.
    sb.window.atComputeTripScore = function () {
      return { score: 77, deductions: rows };
    };
    const trip2 = {
      name: 'Ciudad Real Loop',
      missionParams: { origin: 'Ciudad Real' },
      weather: { current: { condition: 'Clear', temp: 21, wind: 4, rain: 0 } },
      days: { D1: {} },
    };
    const slot2 = buildMockSlot();
    sb.window.mountJournalFull(slot2, { mode: 'summary', readOnly: true, trip: trip2, tab: 'briefing' });
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('77/100') !== -1, 'an unrecorded trip reads the full engine, not the weather half');
    t.assert(html2.indexOf('100/100') === -1, 'the weather-only 100 is never painted');
  });

  await tester.group('trip details: the trip description reaches the hero', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const trip = {
      name: 'Sierra Loop',
      desc: 'Two easy days along the ridge with a night at the tarn.',
      missionParams: { origin: 'Granada' },
      days: { D1: {} },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'journal' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('jfd-hero-desc') !== -1, 'the hero has a description line');
    t.assert(html.indexOf('night at the tarn') !== -1, 'and it carries the trip description');

    // A description stored on the plan snapshot is read too.
    const trip2 = {
      name: 'Sierra Loop',
      missionParams: { origin: 'Granada', description: 'Ridge traverse via the tarn.' },
      days: { D1: {} },
    };
    const slot2 = buildMockSlot();
    sb.window.mountJournalFull(slot2, { mode: 'summary', readOnly: true, trip: trip2, tab: 'journal' });
    t.assert(slot2._innerHTML.indexOf('Ridge traverse via the tarn') !== -1,
      'missionParams.description is a description source');

    // Absent → no empty line, and nothing fabricated.
    const slot3 = buildMockSlot();
    sb.window.mountJournalFull(slot3, {
      mode: 'summary', readOnly: true, trip: { name: 'Plain', missionParams: {}, days: { D1: {} } }, tab: 'journal',
    });
    t.assert(slot3._innerHTML.indexOf('jfd-hero-desc') === -1,
      'no description → no empty line');
  });

  await tester.group('trip details: past hazards render when archived (never fabricated)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const trip = {
      name: 'Sierra Loop',
      missionParams: { origin: 'Granada' },
      score: 72,
      days: { D1: {}, D2: {} },
      pastHazards: [{ label: 'Rockfall on the ridge', day: 'D2' }, { label: 'Heatwave midday', icon: '🔥' }],
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'briefing' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Rockfall on the ridge') !== -1 && html.indexOf('(D2)') !== -1,
      'archived past hazards render with their day marker');
    t.assert(html.indexOf('Heatwave midday') !== -1, 'past hazard label renders');
    // Per-day hazards (trip.days[Dn].hazards) feed the section when no
    // trip-level list exists.
    const trip2 = {
      name: 'Sierra Loop',
      missionParams: { origin: 'Granada' },
      days: { D1: { hazards: ['Creek crossing high'] }, D2: {} },
    };
    const slot2 = buildMockSlot();
    sb.window.mountJournalFull(slot2, { mode: 'summary', readOnly: true, trip: trip2, tab: 'briefing' });
    t.assert(slot2._innerHTML.indexOf('Creek crossing high') !== -1 && slot2._innerHTML.indexOf('(D1)') !== -1,
      'per-day hazards feed the past-hazards list');
    // Absent → no fabricated section content.
    const trip3 = { name: 'Plain', missionParams: { origin: 'X' }, days: { D1: {} } };
    const slot3 = buildMockSlot();
    sb.window.mountJournalFull(slot3, { mode: 'summary', readOnly: true, trip: trip3, tab: 'briefing' });
    t.assert(slot3._innerHTML.indexOf('Rockfall on the ridge') === -1
      && slot3._innerHTML.indexOf('Creek crossing high') === -1,
      'no hazards logged → nothing is fabricated into the past-hazards list');
  });

  await tester.group('trip details audit: achievements + route waypoints + weather card render archived values', (t) => {
    // The briefing tab must surface EVERY plugin's archived data: earned
    // achievements (AchievementRepository), route waypoints + mini map, and
    // the weather snapshot (condition/temp/wind/precip + advisories).
    const trip = {
      name: 'Granada Traverse',
      activity: 'hike',
      locationName: 'Sierra Nevada',
      missionParams: {
        startDate: '2026-04-10T06:00',
        origin: 'Granada',
        destination: 'Capileira',
        route: [
          { name: 'Granada', lat: 37.177, lng: -3.598 },
          { name: 'Mulhacén', lat: 37.054, lng: -3.311 },
          { name: 'Capileira', lat: 36.961, lng: -3.358 },
        ],
        weather: {
          current: { condition: 'Sunny', temp: 21, wind: 12, rain: 5, lo: 9 },
          advisories: [
            { icon: '🚩', label: 'Heatwave midday', severity: 'high' },
            { icon: '💡', label: 'Morning breeze', severity: 'low' },
          ],
        },
      },
      days: { D1: {} },
    };
    const sb = buildSandbox({
      globals: {
        globalIsPluginEnabled: function () { return true; },
        AchievementRepository: {
          getAll: function () {
            // earnedAt is what attributes a badge to a trip: the card lists the
            // ones earned inside the record's own window (user request: only what
            // this trip earned, not every badge the account holds).
            return [
              { emoji: '🏔️', name: 'Summit Seeker', earned: true, earnedAt: '2026-04-10T12:00:00Z' },
              { emoji: '🌙', name: 'Night Owl', earned: false, earnedAt: null },
              { emoji: '🗺️', name: 'Mile Maker', earned: true, earnedAt: '2026-04-11T09:30:00Z' },
            ];
          },
        },
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'briefing' });
    const html = slot._innerHTML;

    // Route & Waypoints: the stored waypoint names render with the map.
    t.assert(html.indexOf('Route &amp; Waypoints') !== -1 || html.indexOf('Route & Waypoints') !== -1,
      'route & waypoints section renders');
    t.assert(html.indexOf('Granada') !== -1 && html.indexOf('Mulhacén') !== -1 && html.indexOf('Capileira') !== -1,
      'every stored waypoint name renders in the route list');
    t.assert(html.indexOf('jfd-map') !== -1, 'waypoint coordinates render a mini route map');

    // Weather card: snapshot condition + numbers render.
    t.assert(html.indexOf('Weather') !== -1, 'weather card renders');
    t.assert(html.indexOf('Sunny') !== -1, 'weather card shows the stored condition');
    t.assert(html.indexOf('21°C') !== -1, 'weather card shows the stored high temp');
    t.assert(html.indexOf('9°C') !== -1, 'weather card shows the stored night low');
    t.assert(html.indexOf('12 km/h') !== -1, 'weather card shows the stored wind');
    t.assert(html.indexOf('5%') !== -1, 'weather card shows the stored precipitation');

    // Achievements: only the badges THIS trip earned render.
    t.assert(html.indexOf('Achievements') !== -1, 'achievements section renders');
    t.assert(html.indexOf('Summit Seeker') !== -1, 'a badge earned during the trip renders');
    t.assert(html.indexOf('Mile Maker') !== -1, 'second earned badge renders');
    t.assert(html.indexOf('Night Owl') === -1, 'unearned badge is NOT rendered');
    t.assert(html.indexOf('2 on this trip') !== -1, 'the chip counts this trip\'s badges');
  });

  await tester.group('Trip Details journal tab shows ALL logged values (crew chips, pitch, hydration, tags/notes)', (t) => {
    // User request 2026-09: the Trip Details journal tab was missing a lot
    // of the values the user actually logged — crew morale/notes, the pitch
    // & camp rows, hydration/nutrition detail, and tags + non-photo links
    // only lived in the editor. The summary journal tab must render them.
    const trip = {
      name: 'Sierra Traverse',
      activity: 'hike',
      locationName: 'Sierra Nevada',
      missionParams: {
        startDate: '2026-04-10T06:00',
        origin: 'Granada',
        destination: 'Capileira',
        crew: '__self__,prt-1788764523760-5t1o',
      },
      days: {
        D1: {
          title: 'Day one on the ridge',
          mood: 'Great',
          rating: 5,
          distance: 12,
          elevation: 800,
          movingTime: 4.5,
          sleep: 7.5,
          energy: 80,
          crewMorale: 'Fired Up',
          crewNotes: 'Everyone kept pace on the climb.',
          waterConsumed: 2.5,
          electrolytes: 3,
          nutritionCalories: 2600,
          nutritionProtein: 120,
          nutritionFoodKg: 1.4,
          actualWeight: 9.2,
          weatherCondition: 'Clear',
          actualMinTemp: 4,
          actualMaxTemp: 19,
          weatherNotes: 'Cold start, warmed up by noon.',
          pitchGround: 'Comfortable',
          pitchWind: 'Sheltered',
          pitchNoise: 'Very quiet',
          pitchSleep: 'Slept great',
          pitchNotes: 'Best pitch of the trip.',
          hydrationNotes: 'Spring at the col was reliable.',
          gearNotes: 'Swapped rain shell for wind layer.',
          tags: ['sunrise', 'ridge', 'wildlife'],
          moments: [{ icon: '📍', time: '08:12', text: 'Reached the col' }],
          notes: 'Long but rewarding day.',
          links: [{ title: 'Route map', url: 'https://example.com/map' }],
        },
      },
    };
    const sb = buildSandbox({
      globals: { globalIsPluginEnabled: function () { return true; } },
    });
    // appDataStore crew members resolve the raw ids to names.
    sb.window.appDataStore = {
      getCrewMembers: function () {
        return [
          { memberId: '__self__', name: 'You', emoji: 'Y' },
          { memberId: 'prt-1788764523760-5t1o', name: 'Sam', emoji: 'S', bg: 'linear-gradient(135deg,#3b82f6,#0ea5e9)' },
        ];
      },
    };
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    // Crew chips live in the Briefing tab's Trip Facts card (the journal tab
    // renders the per-day sections) — mount both tabs to cover each surface.
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip, tab: 'briefing' });
    const htmlBrief = slot._innerHTML;
    t.assert(htmlBrief.indexOf('jfd-crew-chip') !== -1, 'crew renders as chips in the briefing facts');
    t.assert(htmlBrief.indexOf('>You<') !== -1 && htmlBrief.indexOf('>Sam<') !== -1,
      'crew chips show member names, not raw ids (got ' + (htmlBrief.match(/jfd-crew-chip[\s\S]{0,80}/g) || []).join(' | ') + ')');
    t.assert(htmlBrief.indexOf('__self__') === -1 && htmlBrief.indexOf('prt-1788764523760-5t1o') === -1,
      'no raw crew ids leak into Trip Details');

    const slotJ = buildMockSlot();
    sb.window.mountJournalFull(slotJ, { mode: 'summary', readOnly: true, trip, tab: 'journal' });
    const html = slotJ._innerHTML;
    // Journal tab detail sections.
    t.assert(html.indexOf('Pitch & Camp') !== -1, 'journal tab renders the Pitch & Camp section');
    t.assert(html.indexOf('Ground Comfort') !== -1 && html.indexOf('Comfortable') !== -1,
      'pitch ground comfort row shows the logged value');
    t.assert(html.indexOf('Wind Shelter') !== -1 && html.indexOf('Sheltered') !== -1,
      'pitch wind shelter row shows the logged value');
    t.assert(html.indexOf('Best pitch of the trip.') !== -1, 'pitch notes render');
    t.assert(html.indexOf('Hydration & Nutrition') !== -1, 'hydration detail card renders');
    t.assert(html.indexOf('2.5 L') !== -1 && html.indexOf('3 tabs') !== -1 && html.indexOf('2600 kcal') !== -1,
      'water/electrolytes/calories show their logged values');
    t.assert(html.indexOf('Spring at the col was reliable.') !== -1, 'hydration notes render');
    t.assert(html.indexOf('Everyone kept pace on the climb.') !== -1, 'crew notes render');
    t.assert(html.indexOf('Tags & Links') !== -1, 'tags & links section renders');
    t.assert(html.indexOf('#sunrise') !== -1 && html.indexOf('#wildlife') !== -1, 'logged tags render');
    t.assert(html.indexOf('Route map') !== -1, 'non-photo link renders');
    t.assert(html.indexOf('Swapped rain shell for wind layer.') !== -1, 'gear notes render');
    t.assert(html.indexOf('Cold start, warmed up by noon.') !== -1, 'weather notes render');
  });

  await tester.group('registerIfReady: mounts the canonical journal panel as trip details', (t) => {
    const registrations = {};
    const inspector = {
      registerIfReady(id, loader) { registrations[id] = loader(); },
    };
    const sb = buildSandbox({ inspector });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    t.assert(typeof registrations['journal'] === 'object', 'journal panel is registered');
    t.assert(registrations['journal']._isBridge === true, 'journal bridge mounts in the rail (not modal)');
    t.assert(typeof registrations['journal'].mount === 'function', 'journal panel exposes mount');

    // Mount through the registered panel object with a past trip → summary view.
    const slot = buildMockSlot();
    const mockTrip = {
      name: 'Lakes Loop',
      km: 14.2,
      elevationGain: 860,
      durationHrs: 6,
      journal: ['Crisp morning climb', 'Alpine lunch', 'Storm rolled in']
    };
    registrations['journal'].mount(slot, { mode: 'summary', readOnly: true, trip: mockTrip });

    t.assert(slot._innerHTML.indexOf('jf-trip-summary') !== -1, 'registers a summary-mode trip-details view');
    t.assert(slot._innerHTML.indexOf('Lakes Loop') !== -1, 'trip-details view renders the trip name');
    // User request: Trip Details now has tabs (Briefing / Gear Packed /
    // Journal) mirroring the Active Trip — briefing is the default tab.
    t.assert(slot._innerHTML.indexOf('data-jfd-tab="briefing"') !== -1
      && slot._innerHTML.indexOf('data-jfd-tab="gear"') !== -1
      && slot._innerHTML.indexOf('data-jfd-tab="journal"') !== -1,
      'trip details render the Briefing / Gear Packed / Journal tabs');
    t.assert(slot._innerHTML.indexOf('Trip Facts') !== -1, 'default tab renders the briefing (Trip Facts)');

    // Journal tab keeps the per-day log (day pills from the trip entries).
    const journalSlot = buildMockSlot();
    registrations['journal'].mount(journalSlot, { mode: 'summary', readOnly: true, trip: mockTrip, tab: 'journal' });
    t.assert(journalSlot._innerHTML.indexOf('D1') !== -1 && journalSlot._innerHTML.indexOf('D3') !== -1,
      'day pills derive from the trip journal entries (D1..D3) on the Journal tab');
    // Archived day lists are re-keyed D1-first: the first entry pill labels
    // "Day 1" (1-based keys render as-is, not shifted again).
    t.assert(journalSlot._innerHTML.indexOf('data-jfs-day="D1"') !== -1
      && journalSlot._innerHTML.indexOf('>Day 1') !== -1
      && journalSlot._innerHTML.indexOf('>Day 2') !== -1,
      'archived D1-space day pills label 1-based without a double shift');
  });

  await tester.group('Plan similar trip: seeds the designer from the trip being read', (t) => {
    // User request: the summary's footer CTA hands the trip over to the Trip
    // Designer pre-filled. The handoff is the app's existing "described trip →
    // designer draft" seam (the Inspiration widget's): write a draft + flag the
    // next mount to hydrate it + flip the shell to 'designing'.
    const trip = {
      title: 'Old Ridge Loop',
      missionParams: {
        origin: 'Malagon', originName: 'Malagon', originLat: 39.05, originLon: -3.85,
        destination: 'Madrid', destinationName: 'Madrid', destinationLat: 40.4168, destinationLon: -3.7038,
        activity: 'Hiking', durationDays: 3, distanceKm: 42.5,
      },
    };
    const store = {};
    let mode = null;
    let gates = 0;
    let closed = 0;
    const sb = buildSandbox({
      localStorage: store,
      inspector: { close: function () { closed++; } },
      globals: {
        globalConfirmTripCreation: function (fn) { gates++; sb.window.__proceed = fn; },
        globalShellMode: { set: function (m) { mode = m; } },
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip: trip });
    const planBtn = slot.querySelector('[data-jfs-action="plan-similar"]');
    t.assert(!!planBtn, 'the Plan similar trip CTA is rendered + wired');
    if (planBtn) planBtn.click();

    t.assert(gates === 1, 'the shared create-trip gate is the only exit (never a silent handoff)');
    t.assert(!store['td_shell_designer_draft'] && !sb.window.__tdInspirationDraft && mode === null,
      'nothing is written or navigated while the gate is still undecided');

    // The gate's canonical teardown clears the draft key before proceeding —
    // the seed must have been read BEFORE that (a live trip would otherwise
    // seed from nothing).
    delete store['td_shell_designer_draft'];
    if (typeof sb.window.__proceed === 'function') sb.window.__proceed();
    // The seed travels IN MEMORY (user report: a prefill written to
    // `td_shell_designer_draft` read as a CREATED trip to every reader, so an
    // abandoned hand-off left a phantom trip — the marker contract in
    // js/views/trip-designer/draft.mjs).
    const seed = sb.window.__tdInspirationDraft || {};
    t.assert(seed.origin === 'Malagon' && seed.originLat === 39.05 && seed.originLon === -3.85,
      'seed carries the first WHERE end label + position');
    t.assert(seed.destination === 'Madrid' && seed.destinationLat === 40.4168 && seed.destinationLon === -3.7038,
      'seed carries the second WHERE end label + position');
    t.assert(seed.activity === 'Hiking' && seed.durationDays === 3 && seed.estimatedDistance === 42.5,
      'seed carries WHAT + how long + the distance');
    t.assert(seed.tripName === undefined && seed.routeId === undefined && seed.startDate === undefined,
      'seed invents no name, no route association and no dates');
    t.assert(store['td_shell_designer_draft'] === undefined,
      'the handoff writes NO trip key — a prefill is not a created trip');
    t.assert(mode === 'designing' && closed === 1,
      'the drawer closes and the shell flips to designing');
  });

  await tester.group('Plan similar trip: a LIVE trip seeds from its own draft before the gate wipes it', (t) => {
    // The hazard this pins: for a live trip the subject and the target are the
    // SAME key, and the gate's canonical teardown (atClearActiveTripState)
    // clears it — so a subject read inside the proceed callback seeds from
    // nothing exactly when the user is mid-trip.
    const liveDraft = {
      origin: 'Barcelona', originName: 'Barcelona', originLat: 41.39, originLon: 2.17,
      destination: 'Girona', destinationLat: 41.98, destinationLon: 2.82,
      activity: 'cycle', durationDays: 2, distance: 120, tripName: 'Coast Run',
    };
    const store = { td_shell_designer_draft: JSON.stringify(liveDraft) };
    let mode = null;
    let gates = 0;
    const sb = buildSandbox({
      localStorage: store,
      globals: {
        globalConfirmTripCreation: function (fn) { gates++; sb.window.__proceed = fn; },
        globalShellMode: { set: function (m) { mode = m; } },
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    // A live summary mount carries no trip object → the subject is the live
    // designer draft (the trip this summary is about).
    sb.window.mountJournalFull(slot, { mode: 'summary' });
    const planBtnLive = slot.querySelector('[data-jfs-action="plan-similar"]');
    if (planBtnLive) planBtnLive.click();
    t.assert(gates === 1, 'a live trip goes through the same gate');

    // The gate's teardown, then its proceed.
    delete store['td_shell_designer_draft'];
    if (typeof sb.window.__proceed === 'function') sb.window.__proceed();
    const seed = sb.window.__tdInspirationDraft || {};
    t.assert(seed.origin === 'Barcelona' && seed.destination === 'Girona',
      'a live trip seeds both WHERE ends from its own draft');
    t.assert(seed.activity === 'cycle' && seed.durationDays === 2 && seed.estimatedDistance === 120,
      'a live trip seeds activity, length and distance (draft.distance chain)');
    t.assert(seed.tripName === undefined && seed.originLat === 41.39,
      'the new trip gets its own name but keeps the located end');
    t.assert(mode === 'designing' && !!sb.window.__tdInspirationDraft,
      'the handoff completes after the gate approves');

    // No gate available (pre-gate sandboxes) → the handoff still runs.
    const store2 = { td_shell_designer_draft: JSON.stringify(liveDraft) };
    let mode2 = null;
    const sb2 = buildSandbox({
      localStorage: store2,
      globals: { globalShellMode: { set: function (m) { mode2 = m; } } },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb2);
  vm.runInContext(stripEsm(mjsSrc), sb2);
    const slot2 = buildMockSlot();
    sb2.window.mountJournalFull(slot2, { mode: 'summary' });
    const planBtn2 = slot2.querySelector('[data-jfs-action="plan-similar"]');
    if (planBtn2) planBtn2.click();
    const seed2 = sb2.window.__tdInspirationDraft || {};
    t.assert(mode2 === 'designing' && seed2.origin === 'Barcelona',
      'no gate available → the handoff still completes');
    t.assert(store2['td_shell_designer_draft'] === JSON.stringify(liveDraft),
      'and the live trip key is left exactly as it was — the prefill overwrites nothing');
  });

  await tester.group('historical trip summary is truly read-only (Edit hidden, Copy/Close kept)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    // Past trip object → no Edit affordance anywhere.
    const pastSlot = buildMockSlot();
    sb.window.mountJournalFull(pastSlot, {
      mode: 'summary', readOnly: true,
      trip: { name: 'Old Ridge', km: 9, elevationGain: 300 },
    });
    t.assert(pastSlot._innerHTML.indexOf('data-jfs-action="edit"') === -1
      && pastSlot._innerHTML.indexOf('data-jfs-action="edit-btn"') === -1
      && pastSlot._innerHTML.indexOf('Edit Trip Log') === -1,
      'past trip summary hides every Edit affordance');
    t.assert(pastSlot._innerHTML.indexOf('data-jfs-action="copy-summary"') === -1
      && pastSlot._innerHTML.indexOf('data-jfs-action="plan-similar"') !== -1,
      'past trip summary swaps the duplicate Copy for Plan similar trip');
    t.assert(pastSlot._innerHTML.indexOf('data-jfs-action="copy"') !== -1,
      'past trip summary keeps the header Copy');
    t.assert(pastSlot._innerHTML.indexOf('data-jfs-action="close"') !== -1,
      'past trip summary keeps Close');

    // Live summary (no trip object) keeps the header Edit for the active
    // journal. The FOOTER "Edit Trip Log" button is hidden for now (user
    // request) while its handler stays wired, so the header is the one door.
    const liveSlot = buildMockSlot();
    sb.window.mountJournalFull(liveSlot, { mode: 'summary' });
    t.assert(liveSlot._innerHTML.indexOf('data-jfs-action="edit"') !== -1,
      'live summary keeps the header Edit affordance');
    t.assert(liveSlot._innerHTML.indexOf('data-jfs-action="edit-btn"') === -1,
      'the footer Edit Trip Log button is hidden for now');
    // NOTE: this sandbox installs no `window.atUpdateArchivedTrip`, so the
    // archived half above is the NO-SEAM case: an archived record whose edit
    // could not be saved stays read-only rather than opening an editor over an
    // empty state. The seam-present case (an archived day that IS editable, and
    // where the edit lands) is the next group.
  });

  await tester.group('an archived trip day is editable, and the edit lands in BOTH history stores', (t) => {
    // User request: "finish trip. I do want to be able to modify the journal
    // when the trip is in the summary mode. not just adding notes".
    //
    // An archived record lives in TWO stores — `mission_history_logs` (read by
    // the journal panel) and `trip_dialed_pastLogs_cache` (read by the shell
    // history widgets) — so an edit that reached only one would show a
    // corrected day in one surface and the old one in the other. This widget
    // knows exactly ONE write seam and the stores are that seam's job, so the
    // seam is loaded here EXTRACTED FROM ActiveTripView's OWN SOURCE rather
    // than re-typed: a stub that happens to write both keys would keep passing
    // while the shipped function quietly lost one of them.
    const archived = {
      timestamp: 1762000000000,
      tripName: 'Sierra Loop',
      days: { D0: { notes: 'Summit day', mood: 'Great' }, D1: { notes: 'Rain all afternoon' } },
      stats: { km: 9, elevGain: 300 },
      score: 88,
    };
    const older = { timestamp: 1761000000000, tripName: 'Old Ridge', days: { D0: { notes: 'First trip' } } };
    const store = {
      mission_history_logs: JSON.stringify([archived, older]),
      trip_dialed_pastLogs_cache: JSON.stringify([archived, older]),
      // The LIVE journal of the next trip — the state an archived save must
      // never touch. The finish teardown has already cleared it, so a write
      // here would plant a finished trip's day on the next trip's journal.
      td_active_trip_journal: JSON.stringify({ days: { D0: { notes: 'next trip' } } }),
    };
    const toasts = [];
    const sb = buildSandbox({
      localStorage: store,
      globals: { globalShowToast: function (msg) { toasts.push(String(msg)); } },
    });
    const atSrc = fs.readFileSync(path.join(__dirname, '..', 'ActiveTripView.mjs'), 'utf8');
    const seamSrc = (/function atUpdateArchivedTrip\(next, prev\)[\s\S]*?\n}/.exec(atSrc) || [''])[0];
    t.assert(seamSrc.length > 0, 'ActiveTripView still owns an atUpdateArchivedTrip write-back seam');
    vm.runInContext(seamSrc, sb);
    sb.window.atUpdateArchivedTrip = sb.atUpdateArchivedTrip;
    t.assert(typeof sb.window.atUpdateArchivedTrip === 'function',
      'the seam is reachable from the widget (it is the ONE writer of an archived record)');
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    // 1. The CAPABILITY decides the affordance: with a seam to write through,
    //    an archived summary offers Edit. (Without one it stays hidden — the
    //    group above pins that half.)
    const slot = buildMockSlot();
    const props = { mode: 'summary', readOnly: true, trip: archived };
    sb.window.mountJournalFull(slot, props);
    t.assert(slot._innerHTML.indexOf('data-jfs-action="edit"') !== -1,
      'an archived summary offers the header Edit once the write-back seam exists');
    t.assert(slot._innerHTML.indexOf('data-jfs-action="edit-btn"') === -1,
      '…and the footer button stays hidden (handler kept wired)');

    // 2. THE EDIT: one day, through the widget's own archived save path.
    const editedDay = { notes: 'Summit day, corrected', mood: 'Great' };
    const saved = sb._jfSaveArchivedDay(slot, props, archived, 'D1', editedDay);
    t.assert(saved === true, 'the save reports success');
    const legacy = JSON.parse(store.mission_history_logs);
    const cache = JSON.parse(store.trip_dialed_pastLogs_cache);
    t.assert(legacy.length === 2 && cache.length === 2,
      'both stores keep their length — the record is REPLACED, never appended (got '
        + legacy.length + ' / ' + cache.length + ')');
    [['mission_history_logs', legacy], ['trip_dialed_pastLogs_cache', cache]].forEach(function (pair) {
      const entry = pair[1][0];
      t.assert(!!entry && !!entry.days && !!entry.days.D1 && entry.days.D1.notes === 'Summit day, corrected',
        pair[0] + ' carries the edited day (got ' + JSON.stringify(entry && entry.days && entry.days.D1) + ')');
      t.assert(!!entry.days.D0 && entry.days.D0.notes === 'Summit day',
        '…and the day that was not edited is untouched');
      t.assert(entry.timestamp === archived.timestamp,
        '…on the same record — identity preserved, so it keeps its place in history');
      t.assert(!!entry.stats && entry.stats.km === 9 && entry.score === 88,
        '…with the recorded facts left alone: an edited day does not re-score the trip');
      t.assert(!!pair[1][1] && pair[1][1].tripName === 'Old Ridge'
        && pair[1][1].days.D0.notes === 'First trip',
        '…and the older trip sharing the store is not touched');
    });
    t.assert(archived.days.D1.notes === 'Rain all afternoon',
      'the record object it was handed is not mutated — the edit lives in the stores');
    t.assert(JSON.parse(store.td_active_trip_journal).days.D0.notes === 'next trip',
      'the LIVE journal of the next trip is never written by an archived save');
    t.assert(/if \(_archiveEntry\) \{\s*_jfSaveArchivedDay\(/.test(mjsSrc),
      'the editor submit path routes an archived record through that save, not through the live state');

    // 3. A save that matches no record is REPORTED, never painted as done —
    //    the failure mode where a corrected log looks saved and is not.
    toasts.length = 0;
    const ghost = { timestamp: 1761999999999, days: { D0: { notes: 'not in history' } } };
    const failed = sb._jfSaveArchivedDay(buildMockSlot(), props, ghost, 'D0', editedDay);
    t.assert(failed === false, 'a record that is not in history does not report success');
    t.assert(toasts.join(' ').indexOf('Could not save') !== -1,
      'and says so instead of repainting as saved (got ' + JSON.stringify(toasts) + ')');
    t.assert(JSON.parse(store.mission_history_logs)[0].days.D1.notes === 'Summit day, corrected'
      && JSON.parse(store.trip_dialed_pastLogs_cache)[0].days.D1.notes === 'Summit day, corrected',
      '…and neither store was damaged by the failed write');
  });

  await tester.group('the archived Edit control opens the day editor, and its SUBMIT writes both stores', (t) => {
    // The group above proves the save seam; this one proves the journey reaches
    // it. The Edit control has to hand the RECORD to the editor (`_archiveEntry`),
    // the editor has to seed from that record's day, and the form's submit has to
    // route to the archived save instead of the live journal state — three
    // wiring steps that a save-only test would leave unmeasured.
    const FORM_NOTES = 'Summit day, corrected through the form';
    const archived = {
      timestamp: 1762000100000,
      tripName: 'Sierra Loop',
      days: { D0: { notes: 'Summit day' }, D1: { notes: 'Rain all afternoon' } },
      stats: { km: 9 },
      score: 88,
    };
    const older = { timestamp: 1761000000000, tripName: 'Old Ridge', days: { D0: { notes: 'First trip' } } };
    const store = {
      mission_history_logs: JSON.stringify([archived, older]),
      trip_dialed_pastLogs_cache: JSON.stringify([archived, older]),
      td_active_trip_journal: JSON.stringify({ days: { D0: { notes: 'next trip' } } }),
    };
    const toasts = [];
    const sb = buildSandbox({
      localStorage: store,
      globals: { globalShowToast: function (msg) { toasts.push(String(msg)); } },
    });
    // `new FormData(form)` is the editor's ONE read of the form, so the browser's
    // side of the contract is the only thing stubbed here: what the user typed.
    sb.FormData = function (form) {
      void form;
      return {
        get: function (name) {
          if (name === 'notes') return FORM_NOTES;
          if (name === 'mood') return 'Great';
          return '';
        },
      };
    };
    const atSrc = fs.readFileSync(path.join(__dirname, '..', 'ActiveTripView.mjs'), 'utf8');
    const seamSrc = (/function atUpdateArchivedTrip\(next, prev\)[\s\S]*?\n}/.exec(atSrc) || [''])[0];
    vm.runInContext(seamSrc, sb);
    sb.window.atUpdateArchivedTrip = sb.atUpdateArchivedTrip;
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    // The slot answers the two queries this journey uses: the Edit control it
    // wires, and the form its submit handler is bound to. Everything else is the
    // harness's empty answer, exactly like a surface nobody clicks.
    const editWired = { click: null };
    const slot = buildMockSlot();
    slot.querySelectorAll = function (sel) {
      if (typeof sel === 'string' && sel.indexOf('[data-jfs-action="edit"') !== -1) {
        return [{ addEventListener: function (type, fn) { if (type === 'click') editWired.click = fn; } }];
      }
      return [];
    };
    // `tab: 'journal'` because the per-day sections (the Day Notes card among
    // them) are the JOURNAL tab's body — the historical surface defaults to
    // Briefing, and the repaint has to stay where the edit was made.
    const props = { mode: 'summary', readOnly: true, trip: archived, activeDay: 'D1', tab: 'journal' };
    sb.window.mountJournalFull(slot, props);
    t.assert(typeof editWired.click === 'function', 'the archived summary wires an Edit control');

    // ── Edit → the day editor, seeded from the record ──
    editWired.click();
    t.assert(slot._innerHTML.indexOf('jfs-edit-mode') !== -1
      && slot._innerHTML.indexOf('name="notes"') !== -1,
      'the Edit control opens the day editor');
    t.assert(slot._innerHTML.indexOf('Rain all afternoon') !== -1,
      'and the editor is seeded from the ARCHIVED day it is about to write');
    const submit = slot._listeners && slot._listeners['#jfe-form:submit'];
    t.assert(typeof submit === 'function', 'the editor form is wired for submit');

    // ── Submit → both stores, in place ──
    submit({ preventDefault: function () {} });
    const legacy = JSON.parse(store.mission_history_logs);
    const cache = JSON.parse(store.trip_dialed_pastLogs_cache);
    t.assert(legacy[0].days.D1.notes === FORM_NOTES && cache[0].days.D1.notes === FORM_NOTES,
      'the submitted day lands in BOTH stores (got ' + JSON.stringify(legacy[0].days.D1)
        + ' / ' + JSON.stringify(cache[0].days.D1) + ')');
    t.assert(legacy[0].days.D0.notes === 'Summit day' && cache[0].days.D0.notes === 'Summit day',
      'the day the user was not editing is untouched');
    t.assert(legacy.length === 2 && cache.length === 2
      && legacy[0].timestamp === archived.timestamp && legacy[1].tripName === 'Old Ridge',
      'the record is replaced in place and the older trip is left alone');
    t.assert(JSON.parse(store.td_active_trip_journal).days.D0.notes === 'next trip',
      'the LIVE journal is never written by the form either');
    t.assert(toasts.join(' ').indexOf('Could not save') === -1,
      'a save that landed is not reported as a failure (got ' + JSON.stringify(toasts) + ')');

    // ── …and the summary repaints from what was written ──
    t.assert(slot._innerHTML.indexOf('jfs-edit-mode') === -1,
      'the editor closes back to the summary');
    t.assert(slot._innerHTML.indexOf(FORM_NOTES) !== -1,
      'and the repainted summary reads the CORRECTED record, not the copy it opened with');
  });

  await tester.group('canvas summary mount (props.summary): no drawer chrome, no Logged badge, honest day count', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    // The ActiveTrip summary step passes summary: true — drawer-only chrome
    // (header Copy/Close, footer Delete Trip) must not appear on the canvas.
    const canvasSlot = buildMockSlot();
    sb.window.mountJournalFull(canvasSlot, {
      mode: 'summary', readOnly: true, summary: true,
      trip: { title: 'Sierra Loop', missionParams: { durationDays: 3 }, days: { D1: { distance: 9 } } },
    });
    const html = canvasSlot._innerHTML;
    t.assert(html.indexOf('data-jfs-action="copy"') === -1 && html.indexOf('data-jfs-action="close"') === -1,
      'canvas summary hides the drawer header actions (Copy/Close)');
    t.assert(html.indexOf('data-jfs-action="delete-trip"') === -1 && html.indexOf('Delete Trip') === -1,
      'canvas summary hides Delete Trip (history-details only)');
    t.assert(html.indexOf('Logged ✓') === -1 && html.indexOf('Logged') === -1,
      'Logged badge removed from the summary hero');
    t.assert(html.indexOf('🗓️ 3 days') !== -1,
      'day pill reports the planned 3-day duration, not the single logged day');

    // Same archived trip inside the history detail drawer keeps the drawer
    // chrome + Delete (history-only surface).
    const drawerSlot = buildMockSlot();
    sb.window.mountJournalFull(drawerSlot, {
      mode: 'summary', readOnly: true,
      trip: { title: 'Sierra Loop', missionParams: { durationDays: 3 }, days: { D1: { distance: 9 } } },
    });
    t.assert(drawerSlot._innerHTML.indexOf('data-jfs-action="copy"') !== -1
      && drawerSlot._innerHTML.indexOf('data-jfs-action="delete-trip"') !== -1,
      'drawer mount keeps Copy + Delete Trip');
  });

  await tester.group('Export Journal PDF payload carries the trip name/desc/photo/tags/pitch', (t) => {
    // User request: the full-journal PDF export was missing the trip's own
    // name, description, cover photo link, tags and the pitch & camp
    // snapshot. The payload must map them from the archived trip (and the
    // live journal state) so the print-export header can render them.
    let captured = null;
    const trip = {
      title: 'Sierra Loop',
      desc: 'A three-day high route with exposed ridges.',
      photoUrl: 'https://images.unsplash.com/photo-abc?w=700',
      tags: ['alpine'],
      pitch: { score: 88, wind: 6, rain: 10, temp: 25, recommendedDeparture: '2026-08-10T17:30' },
      days: {
        D0: { mood: 'Great', notes: 'Summit day', moments: [{ icon: '📍', text: 'Top', time: '07:30' }], tags: ['ridge'] },
        D1: { mood: 'Tired' },
      },
    };
    const sb = buildSandbox({
      localStorage: {},
      globals: {
        PrintExport: {
          openJournalPdf: function (payload) { captured = payload; return true; },
        },
        globalShowToast: function () {},
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip: trip });
    // Historical Trip Details: the single Export PDF action routes through
    // the shared full-journal feature with the archived trip attached.
    slot._listeners['[data-jfs-action="export-pdf"]:click']();
    t.assert(captured !== null, 'PrintExport.openJournalPdf was called with the payload');
    if (captured) {
      t.assert(captured.tripName === 'Sierra Loop',
        'payload carries the trip name (got ' + captured.tripName + ')');
      t.assert(captured.desc === 'A three-day high route with exposed ridges.',
        'payload carries the trip description');
      t.assert(captured.photo === 'https://images.unsplash.com/photo-abc?w=700',
        'payload carries the cover photo link');
      t.assert(Array.isArray(captured.tags) && captured.tags.indexOf('alpine') !== -1,
        'payload carries trip-level tags');
      t.assert(captured.pitch && captured.pitch.score === 88 && captured.pitch.depart === '2026-08-10T17:30',
        'payload carries the pitch & camp snapshot (score + best depart)');
      t.assert(captured.pitch.wind === 6 && captured.pitch.rain === 10 && captured.pitch.temp === 25,
        'payload carries the pitch factors (wind/rain/temp)');
      t.assert(captured.days.length === 2, 'payload maps both journal days');
    }
    // Live journal state fallback: tripName/tripDesc/tripPhotoUrl map too
    // (the live summary's Export PDF routes through the same feature).
    let capturedLive = null;
    const sb2 = buildSandbox({
      localStorage: {
        td_active_trip_journal: JSON.stringify({
          tripName: 'Evening Loop', tripDesc: 'Quick after-work loop', tripPhotoUrl: 'https://img.example.com/e.jpg',
          activeDay: 'D0', days: { D0: { mood: 'Chill' } },
        }),
      },
      globals: {
        PrintExport: {
          openJournalPdf: function (payload) { capturedLive = payload; return true; },
        },
        globalShowToast: function () {},
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb2);
  vm.runInContext(stripEsm(mjsSrc), sb2);
    const slot2 = buildMockSlot();
    sb2.window.mountJournalFull(slot2, { mode: 'summary' });
    slot2._listeners['[data-jfs-action="export-pdf"]:click']();
    t.assert(capturedLive && capturedLive.tripName === 'Evening Loop',
      'live state maps tripName into the payload');
    t.assert(capturedLive && capturedLive.desc === 'Quick after-work loop',
      'live state maps tripDesc into the payload');
    t.assert(capturedLive && capturedLive.photo === 'https://img.example.com/e.jpg',
      'live state maps tripPhotoUrl into the payload');
  });

  await tester.group('plain-text journal export: every day in one file, trip+range filename', (t) => {
    // User report: the text fallback exported only the day being viewed, so a
    // 3-day journal downloaded one day. Both export sites now go through the
    // ONE all-days serializer with a filename built from the trip's own name
    // and date range (audit 2026-09 J9).
    const sb = buildSandbox({ localStorage: {}, globals: { globalIsPluginEnabled: function () { return true; } } });
    const svc = loadService(sb);
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const cap = installTextDownloadCapture(sb);
    const trip = {
      name: 'Sierra High Route',
      startDate: '2026-07-14T07:00',
      days: {
        D0: { mood: 'Great', rating: 4, notes: 'Summit at dawn', tags: ['ridge'], moments: [{ time: '06:40', text: 'First light on the ridge' }] },
        D1: { mood: 'Tired', rating: 3, notes: 'Long traverse', hazards: ['Loose scree'] },
        D2: { mood: 'Stoked', rating: 5, notes: 'Glacier lake swim' },
      },
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'edit', trip: trip });
    slot._listeners['#jf-export-btn:click']();

    t.assert(cap.filename === 'journal-sierra-high-route-2026-07-14-to-2026-07-16.txt',
      'filename carries the slugged trip name + day date range (got ' + cap.filename + ')');
    t.assert(cap.text.indexOf('Trip Journal — Sierra High Route') !== -1,
      'text header carries the trip name');
    t.assert(cap.text.indexOf('Dates: 2026-07-14 – 2026-07-16') !== -1,
      'text header carries the date range');
    t.assert(cap.text.indexOf('── Day 1') !== -1 && cap.text.indexOf('── Day 2') !== -1
      && cap.text.indexOf('── Day 3') !== -1,
      'all three day blocks render, not just the viewed day');
    t.assert(cap.text.indexOf('── Day 1 · ' + svc.dayDateLabel('D0', '2026-07-14T07:00')) !== -1,
      'day blocks carry the same date seam as the day nav');
    t.assert(cap.text.indexOf('Summit at dawn') !== -1 && cap.text.indexOf('Long traverse') !== -1
      && cap.text.indexOf('Glacier lake swim') !== -1,
      'every day\'s notes are in the file');
    t.assert(cap.text.indexOf('Hazards:') !== -1 && cap.text.indexOf('Loose scree') !== -1,
      'a day\'s hazards survive the text export');
    t.assert(cap.text.indexOf('::D0') === -1 && cap.text.indexOf('::D2') === -1,
      'the retired per-day header names are gone');

    // The companion (plain) mount exports the LIVE journal through the same
    // serializer: no trip object, so the name comes from the journal state.
    const sb2 = buildSandbox({
      localStorage: {
        td_active_trip_journal: JSON.stringify({
          tripName: 'Evening Loop', activeDay: 'D0',
          days: { D0: { mood: 'Chill', notes: 'River path' }, D1: { mood: 'Wet', notes: 'Rain started' } },
        }),
      },
      globals: { globalIsPluginEnabled: function () { return true; } },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb2);
  vm.runInContext(stripEsm(mjsSrc), sb2);
    const cap2 = installTextDownloadCapture(sb2);
    const slot2 = buildMockSlot();
    sb2.window.mountJournalFull(slot2, {});
    slot2._listeners['#jf-export-btn:click']();
    t.assert(cap2.filename === 'journal-evening-loop.txt',
      'a trip with no readable start drops the date segment (got ' + cap2.filename + ')');
    t.assert(cap2.text.indexOf('River path') !== -1 && cap2.text.indexOf('Rain started') !== -1,
      'the companion export carries both days');

    // An unnamed trip downloads under the honest generic name — never a
    // fabricated place (audit 2026-09 J9 / C5).
    const sb3 = buildSandbox({
      localStorage: {
        td_active_trip_journal: JSON.stringify({ activeDay: 'D0', days: { D0: { notes: 'Nameless wander' } } }),
      },
      globals: { globalIsPluginEnabled: function () { return true; } },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb3);
  vm.runInContext(stripEsm(mjsSrc), sb3);
    const cap3 = installTextDownloadCapture(sb3);
    const slot3 = buildMockSlot();
    sb3.window.mountJournalFull(slot3, {});
    slot3._listeners['#jf-export-btn:click']();
    t.assert(cap3.filename === 'journal.txt',
      'the unnamed-trip filename is the generic one (got ' + cap3.filename + ')');
    t.assert(cap3.text.indexOf('Sierra High Route') === -1,
      'no hardcoded placeholder title leaks into the export');

    // A journal with no day content refuses to download an empty shell.
    const toasts = [];
    const sb4 = buildSandbox({
      localStorage: { td_active_trip_journal: JSON.stringify({ activeDay: 'D0', days: { D0: {} } }) },
      globals: {
        globalIsPluginEnabled: function () { return true; },
        globalShowToast: function (msg) { toasts.push(msg); },
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb4);
  vm.runInContext(stripEsm(mjsSrc), sb4);
    const cap4 = installTextDownloadCapture(sb4);
    const slot4 = buildMockSlot();
    sb4.window.mountJournalFull(slot4, {});
    slot4._listeners['#jf-export-btn:click']();
    t.assert(cap4.clicks === 0, 'an empty journal downloads nothing');
    t.assert(toasts.length === 1 && /Nothing to export/.test(toasts[0]),
      'an empty journal says so instead of silently downloading nothing');
  });

  await tester.group('trip details: Export PDF + Delete Trip actions (history right panel)', (t) => {
    const trip = { name: 'Old Ridge', km: 9, elevationGain: 300, timestamp: 1700000000000, title: 'Old Ridge' };
    const history = JSON.stringify([trip]);
    const printed = { n: 0 };
    let confirmOpts = null;
    let subClosed = 0;
    let refreshed = 0;
    const sb = buildSandbox({
      localStorage: {
        mission_history_logs: history,
        trip_dialed_pastLogs_cache: history,
      },
      globals: {
        print: function () { printed.n++; },
        globalShowDeleteConfirmModal: function (opts) { confirmOpts = opts; },
        globalShowToast: function () {},
      },
      inspector: {
        closeSubPanel: function () { subClosed++; },
        refreshActive: function () { refreshed++; },
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    // Historical trip details → Export PDF + Delete Trip buttons; the live
    // summary (no trip) must NOT offer them.
    const pastSlot = buildMockSlot();
    sb.window.mountJournalFull(pastSlot, { mode: 'summary', readOnly: true, trip: trip });
    t.assert(pastSlot._innerHTML.indexOf('data-jfs-action="export-pdf"') !== -1,
      'historical trip details render an Export PDF action');
    t.assert(pastSlot._innerHTML.indexOf('data-jfs-action="delete-trip"') !== -1,
      'historical trip details render a Delete Trip action');
    t.assert(pastSlot._innerHTML.indexOf('@media print') !== -1 && pastSlot._innerHTML.indexOf('JF_PRINT_CSS') === -1,
      'summary embeds the print-isolation stylesheet for PDF export');
    const liveSlot = buildMockSlot();
    sb.window.mountJournalFull(liveSlot, { mode: 'summary' });
    t.assert(liveSlot._innerHTML.indexOf('data-jfs-action="delete-trip"') === -1,
      'live summary does NOT render Delete Trip (only archived trips)');

    // Export PDF → window.print().
    pastSlot._listeners['[data-jfs-action="export-pdf"]:click']();
    t.assert(printed.n === 1, 'Export PDF triggers window.print()');

    // Delete Trip → confirm dialog captures, then removal + refresh.
    pastSlot._listeners['[data-jfs-action="delete-trip"]:click']();
    t.assert(confirmOpts && confirmOpts.confirmLabel === 'Delete' && typeof confirmOpts.onConfirm === 'function',
      'Delete Trip opens the destructive confirm dialog');
    confirmOpts.onConfirm();
    t.assert(JSON.parse(sb.localStorage.getItem('mission_history_logs')).length === 0,
      'confirm removes the trip from mission_history_logs');
    t.assert(JSON.parse(sb.localStorage.getItem('trip_dialed_pastLogs_cache')).length === 0,
      'confirm removes the trip from trip_dialed_pastLogs_cache');
    t.assert(subClosed === 1 && refreshed === 1,
      'confirm closes the details overlay and refreshes the history panel');
  });

  await tester.group('delete history trip ALWAYS confirms — even without the destructive modal helper (user request)', (t) => {
    // Deleting a history trip is destructive and permanent; a missing
    // globalShowDeleteConfirmModal must NOT let Delete fire instantly — the
    // shared confirm dialog (globalShowConfirmDialogV2) takes over, and the
    // trip is only removed after the user confirms.
    const trip = { name: 'Old Ridge', km: 9, elevationGain: 300, timestamp: 1700000000000, title: 'Old Ridge' };
    const history = JSON.stringify([trip]);
    let v2Opts = null;
    const sb = buildSandbox({
      localStorage: {
        mission_history_logs: history,
        trip_dialed_pastLogs_cache: history,
      },
      globals: {
        // NOTE: no globalShowDeleteConfirmModal on purpose.
        globalShowConfirmDialogV2: function (opts) { v2Opts = opts; },
        globalShowToast: function () {},
      },
      inspector: {
        closeSubPanel: function () {},
        refreshActive: function () {},
      },
    });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip: trip });
    slot._listeners['[data-jfs-action="delete-trip"]:click']();
    t.assert(v2Opts && v2Opts.title === 'Delete Trip' && typeof v2Opts.onConfirm === 'function',
      'delete opens the shared confirm dialog when the destructive modal is unavailable');
    t.assert(JSON.parse(sb.localStorage.getItem('mission_history_logs')).length === 1,
      'cancelling (never confirming) keeps the trip in history');
    v2Opts.onConfirm();
    t.assert(JSON.parse(sb.localStorage.getItem('mission_history_logs')).length === 0,
      'confirm removes the trip from mission_history_logs');
    t.assert(JSON.parse(sb.localStorage.getItem('trip_dialed_pastLogs_cache')).length === 0,
      'confirm removes the trip from trip_dialed_pastLogs_cache');
  });

  await tester.group('summary close: in a sub-panel closes the overlay, not the whole inspector', (t) => {
    // The card's markup and its close handler live in TripSummaryWidget.mjs
    // (user request 2026-11: the recap is not journal code); the journal keeps
    // the adapter, so both modules are in this sandbox.
    const mjs = stripEsm(mjsSrc);
    const cardSrc = stripEsm(summaryWidgetSrc);
    t.assert(/closeSubPanel/.test(cardSrc) && /\.insp-subpanel-overlay/.test(cardSrc),
      'the close handler targets the sub-panel overlay when mounted inside one');
    t.assert(/\n\s+if \(inside\) \{[\s\S]*?closeSubPanel\(\); return;/.test(cardSrc),
      'closing an overlay sub-panel returns early (never closes the inspector)');

    // Functional: slot inside a sub-panel → closeSubPanel wins; standalone
    // slot → falls back to inspector.close().
    const sb = buildSandbox({});
    vm.runInContext(cardSrc, sb);
    vm.runInContext(mjs, sb);
    let subClosed = 0;
    let inspClosed = 0;
    sb.window.globalRightInspector = {
      closeSubPanel: function () { subClosed++; },
      close: function () { inspClosed++; },
    };
    const inOverlay = buildMockSlot();
    inOverlay.closest = function (sel) { return sel === '.insp-subpanel-overlay' ? {} : null; };
    sb.window.mountJournalFull(inOverlay, { mode: 'summary', trip: { name: 'T', km: 1 } });
    inOverlay._listeners['[data-jfs-action="close"]:click']();
    t.assert(subClosed === 1 && inspClosed === 0,
      'close inside a sub-panel closes the overlay only');

    const standalone = buildMockSlot();
    sb.window.mountJournalFull(standalone, { mode: 'summary' });
    standalone._listeners['[data-jfs-action="close"]:click']();
    t.assert(inspClosed === 1 && subClosed === 1,
      'close on a standalone summary closes the inspector');
  });

  await tester.group('pending queue: when InspectorSlot loads later, journal registration is queued and drains', (t) => {
    // No globalRightInspector at eval time → must NOT be silently dropped:
    // the loader is queued on window.__pendingRegistrations for InspectorSlot
    // to drain at its own module evaluation (mountPanel('journal') regression).
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    const queue = sb.window.__pendingRegistrations || [];
    t.assert(Array.isArray(queue) && queue.length >= 1, 'a pending registration was queued');
    const entry = queue.filter((q) => q && q.id === 'journal')[0];
    t.assert(!!entry, 'journal is in the pending queue');
    t.assert(typeof entry.loader === 'function', 'queued journal loader is a function');

    // Simulate InspectorSlot's P5.12 drain: registerIfReady(id, loader) → the
    // panel becomes mountable via mountPanel('journal', props).
    const registered = {};
    const inspector = { registerIfReady(id, loader) { registered[id] = loader(); } };
    sb.window.globalRightInspector = inspector;
    inspector.registerIfReady(entry.id, entry.loader);
    t.assert(!!registered['journal'] && typeof registered['journal'].mount === 'function',
      'drained journal loader registers a mountable panel');

    const slot = buildMockSlot();
    registered['journal'].mount(slot, { mode: 'summary', readOnly: true, trip: { name: 'Queued Trip', km: 8 } });
    t.assert(slot._innerHTML.indexOf('Queued Trip') !== -1 && slot._innerHTML.indexOf('jf-trip-summary') !== -1,
      'drained panel mounts the summary trip-details view');
  });

  await tester.group('mountJournalFull: past trip object renders trip details directly', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    const mockTrip = {
      name: 'Pacific Crest Trail — Section J',
      km: 114.5,
      elevationGain: 4800,
      duration: 36,
      rating: 5,
      notes: 'Epic trek through the Cascades.'
    };
    sb.window.mountJournalFull(slot, { trip: mockTrip, mode: 'summary', tab: 'journal' });

    t.assert(slot._innerHTML.indexOf('Pacific Crest Trail') !== -1, 'renders past trip title');
    t.assert(slot._innerHTML.indexOf('114.5') !== -1 || slot._innerHTML.indexOf('115') !== -1, 'renders past trip distance');
    t.assert(slot._innerHTML.indexOf('4800') !== -1, 'renders past trip elevation');
    t.assert(slot._innerHTML.indexOf('Cascades') !== -1, 'renders past trip field reflections');
  });

  // User request: Trip Details shows as much trip info as we have — the
  // briefing tab carries the score, actual date/time, locations, route,
  // weather, and user links; the gear tab lists the packed items. Links are
  // only rendered for http(s) protocols (AGENTS.md §3.6).
  await tester.group('historical trip details: briefing (score/date/route/links) + gear tabs', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    const trip = {
      name: 'Alpine Traverse',
      activity: 'Backpacking',
      region: 'Banff',
      km: 22,
      elevationGain: 1400,
      crew: 'solo',
      startDate: '2026-07-20T08:30',
      timestamp: new Date('2026-07-22T17:45').getTime(),
      missionParams: {
        origin: 'Lake Louise',
        destination: 'Moraine Lake',
        durationDays: 2,
        intensity: 'high',
        weather: { current: { condition: 'Partly cloudy', temp: 18, lo: 6, wind: 14, rain: 20 } },
        totalList: [
          { name: 'Tent', category: 'Shelter', weight: 1800 },
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        ],
        links: [{ title: 'Trail report', url: 'https://parks.example/report' }],
        wikiUrl: 'https://en.wikipedia.org/wiki/Banff',
      },
    };

    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip: trip });

    t.assert(slot._innerHTML.indexOf('jfd-tabs') !== -1, 'briefing is the default tab with the tab bar');
    t.assert(slot._innerHTML.indexOf('Alpine Traverse') !== -1, 'renders the trip name');
    t.assert(slot._innerHTML.indexOf('Jul 20, 2026') !== -1, 'renders the actual start date (not just D0)');
    t.assert(slot._innerHTML.indexOf('jfd-hero-date') !== -1, 'hero carries the date line');
    t.assert(slot._innerHTML.indexOf('jfd-hero-score') !== -1, 'hero carries the score chip');
    t.assert(slot._innerHTML.indexOf('Lake Louise') !== -1 && slot._innerHTML.indexOf('Moraine Lake') !== -1,
      'briefing renders the origin → destination route');
    t.assert(slot._innerHTML.indexOf('Backpacking') !== -1 && slot._innerHTML.indexOf('Banff') !== -1,
      'briefing renders activity + region');
    t.assert(slot._innerHTML.indexOf('Partly cloudy') !== -1 && slot._innerHTML.indexOf('18°C') !== -1,
      'briefing renders the archived weather snapshot');
    t.assert(slot._innerHTML.indexOf('jfd-adv-high') !== -1, 'briefing renders high-severity advisories');
    t.assert(slot._innerHTML.indexOf('https://parks.example/report') !== -1
      && slot._innerHTML.indexOf('rel="noopener noreferrer"') !== -1,
      'user-added links render with safe noopener rel');
    t.assert(slot._innerHTML.indexOf('Wikipedia') !== -1, 'wikipedia link renders when available');

    // Gear tab: packed items grouped with weights.
    const gearSlot = buildMockSlot();
    sb.window.mountJournalFull(gearSlot, { mode: 'summary', readOnly: true, trip: trip, tab: 'gear' });
    t.assert(gearSlot._innerHTML.indexOf('Tent') !== -1 && gearSlot._innerHTML.indexOf('1800 g') !== -1,
      'gear tab lists the packed items with weights');
    t.assert(gearSlot._innerHTML.indexOf('Shelter') !== -1 && gearSlot._innerHTML.indexOf('Clothing') !== -1,
      'gear tab groups items by category');

    // User report: the hero titled a finished trip "Trip" and printed
    // "📏 0 km" over it. A history entry stores `tripName`, which the hero's
    // name chain skipped (it read name || title || activity and fell through to
    // the generic fallback), and a 0 distance is not a fact worth a chip.
    const namedSlot = buildMockSlot();
    sb.window.mountJournalFull(namedSlot, {
      mode: 'summary', readOnly: true,
      trip: { tripName: 'Ciudad Real Loop', km: 0, durationDays: 1 }
    });
    t.assert(namedSlot._innerHTML.indexOf('Ciudad Real Loop') !== -1,
      'the hero titles the trip from the entry\u2019s own tripName');
    t.assert(namedSlot._innerHTML.indexOf('📏 0 km') === -1,
      'a zero distance does not get its own pill');
    t.assert(namedSlot._innerHTML.indexOf('jfd-hero-kicker') !== -1,
      'the summary label is a kicker, not one more chip');

    // Unsupported link protocol is never rendered (XSS/URL safety).
    const evilTrip = { name: 'X', missionParams: { links: [{ title: 'bad', url: 'javascript:alert(1)' }] } };
    const evilSlot = buildMockSlot();
    sb.window.mountJournalFull(evilSlot, { mode: 'summary', readOnly: true, trip: evilTrip });
    t.assert(evilSlot._innerHTML.indexOf('javascript:alert') === -1, 'non-http(s) links are dropped');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot);
    t.assert(slot.innerHTML.length > 0, 'populated on mount');
    sb.window.unmountJournalFull(slot);
    t.assert(slot.innerHTML === '', 'cleared on unmount');
  });

  await tester.group('journalOpenEditModal: full-screen modal with editor main + Trip Journal Companion side', (t) => {
    // Mirrors the Gear Pack edit modal (user request): tapping the Journal
    // tool opens a full modal — the interactive journal editor in the main
    // canvas (mountJournalWidget mode:edit) and the Trip Journal Companion
    // on the right. Edits persist live; close/Esc/Done re-mount the source
    // slot with the original props.
    const bodyChildren = [];
    const captured = { keydown: null, saved: [] };
    const mkEl = () => ({
      _handlers: {}, _els: {}, _html: '', _attrs: {}, _children: [], _parentNode: null,
      className: '', style: {}, hidden: false, _focused: false,
      get parentNode() { return this._parentNode; },
      set parentNode(v) { this._parentNode = v; },
      get id() { return this._attrs.id || ''; },
      set id(v) { this._attrs.id = String(v); },
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v);
        // Parse the known data-je-em-* containers so querySelector can drive
        // the modal exactly like the widget uses it.
        this._els = {};
        ['[data-je-em-main]', '[data-je-em-side]', '[data-je-em-close]', '[data-je-em-done]'].forEach((sel) => {
          if (this._html.indexOf(sel.slice(1, -1)) !== -1) this._els[sel] = mkEl();
        });
      },
      setAttribute(k, v) { this._attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      classList: { add() {}, remove() {}, contains() { return false; } },
      addEventListener(type, fn) { this._handlers[type] = fn; },
      fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: this, stopPropagation() {} }); },
      appendChild(c) { this._children.push(c); c.parentNode = this; },
      removeChild(c) { const i = this._children.indexOf(c); if (i !== -1) this._children.splice(i, 1); c.parentNode = null; },
      querySelector(sel) { return Object.prototype.hasOwnProperty.call(this._els, sel) ? this._els[sel] : null; },
      querySelectorAll() { return []; },
      focus() { this._focused = true; },
      closest() { return null; },
    });
    const doc = {
      body: {
        children: bodyChildren,
        appendChild(el) { bodyChildren.push(el); el.parentNode = this; },
        removeChild(el) { const i = bodyChildren.indexOf(el); if (i !== -1) bodyChildren.splice(i, 1); el.parentNode = null; },
      },
      head: { appendChild() {} },
      createElement() { return mkEl(); },
      getElementById(id) { return (id === 'at-canvas-inspector-journal') ? atSlot : null; },
      addEventListener(type, fn) { if (type === 'keydown') captured.keydown = fn; },
      removeEventListener(type, fn) { if (type === 'keydown' && captured.keydown === fn) captured.keydown = null; },
    };
    const atSlot = mkEl();
    const editorCalls = [];
    const sb = buildSandbox({});
    sb.document = doc;
    sb.window.addEventListener = function (type, fn) { if (type === 'journal:saved') captured.saved.push(fn); };
    sb.window.removeEventListener = function (type, fn) {
      if (type === 'journal:saved') { const i = captured.saved.indexOf(fn); if (i !== -1) captured.saved.splice(i, 1); }
    };
    // The editor lives in the sibling JournalWidget module; stub it so the
    // modal's main canvas records the edit-mode mount.
    sb.window.mountJournalWidget = function (mainEl, props) {
      editorCalls.push(props);
      mainEl.innerHTML = '<div class="jw-panel">editor</div>';
    };
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    t.assert(typeof sb.window.journalOpenEditModal === 'function',
      'journalOpenEditModal exposed on window (mirrors gearPackOpenEditModal)');
    // AT route passes the PRE-MODAL props (the side-companion state); the
    // modal forces edit mode for its own main canvas.
    t.assert(sb.window.journalOpenEditModal(atSlot, {}) === true,
      'returns true after opening the modal');
    const ov = bodyChildren.find((el) => el.className.indexOf('je-em') !== -1);
    t.assert(ov, 'the .je-em full-screen modal mounts on document.body');
    const mainEl = ov.querySelector('[data-je-em-main]');
    const sideEl = ov.querySelector('[data-je-em-side]');
    t.assert(mainEl && mainEl.innerHTML.indexOf('jw-panel') !== -1,
      'modal main canvas mounts the interactive journal editor');
    t.assert(editorCalls.length === 1 && editorCalls[0].mode === 'edit',
      'editor mounts in edit mode');
    t.assert(sideEl && sideEl.innerHTML.indexOf('Trip Journal Companion') !== -1,
      'modal right column mounts the Trip Journal Companion');

    // journal:saved (dispatched by the editor after a write) re-mounts the
    // companion so the synthesis reflects the edit.
    t.assert(captured.saved.length === 1, 'modal listens for journal:saved');
    captured.saved[0]();
    t.assert(sideEl.innerHTML.indexOf('Trip Journal Companion') !== -1,
      'companion re-mounts on journal:saved');

    // Done button closes the modal and re-mounts the source slot (pre-modal
    // state), exactly like the Gear Pack Update Pack close.
    ov.fire('click', {
      target: { closest: (sel) => (sel === '[data-je-em-done]' ? {} : null), stopPropagation() {} },
      stopPropagation() {},
    });
    t.assert(!bodyChildren.some((el) => el.className.indexOf('je-em') !== -1),
      'Done removes the modal');
    t.assert(atSlot.innerHTML.indexOf('Trip Journal Companion') !== -1,
      'close re-mounts the source slot with the companion');

    // Escape closes a reopened modal.
    sb.window.journalOpenEditModal(atSlot, {});
    t.assert(bodyChildren.some((el) => el.className.indexOf('je-em') !== -1),
      'modal reopens');
    if (captured.keydown) captured.keydown({ key: 'Escape', stopPropagation() {} });
    t.assert(!bodyChildren.some((el) => el.className.indexOf('je-em') !== -1),
      'Escape closes the modal');

    // THE PANEL IS THE LIVE EDITOR, ALWAYS (user request: "do not change the
    // panel, just fill it in"). A record used to swap the main canvas for the
    // read-only Trip Summary recap, so the same card opened two different
    // surfaces depending on what the record carried. Now the record only
    // supplies the editor's STATE — its saved days — because the live key is
    // cleared at finish.
    const archived = { timestamp: 1, tripName: 'Ciudad Real Loop', days: { D1: { notes: 'Rain all afternoon' } } };
    editorCalls.length = 0;
    sb.window.journalOpenEditModal(atSlot, { trip: archived, _archiveEntry: archived });
    const recOv = bodyChildren.find((el) => el.className.indexOf('je-em') !== -1);
    t.assert(recOv, 'the modal opens over a finished trip\u2019s record too');
    const recMain = recOv.querySelector('[data-je-em-main]');
    t.assert(editorCalls.length === 1 && editorCalls[0].mode === 'edit',
      'the LIVE editor is mounted over the record — never the Trip Summary recap');
    t.assert(recMain && recMain.innerHTML.indexOf('jw-panel') !== -1,
      'the recap never replaces the editor in the main canvas');
    t.assert(editorCalls[0].journal && editorCalls[0].journal.days &&
      editorCalls[0].journal.days.D1 &&
      editorCalls[0].journal.days.D1.notes === 'Rain all afternoon',
      'the record\u2019s saved day is handed to the editor as its state');
    // THE SIDE COLUMN IS THE COMPANION (user report: it read "Trip Summary").
    // `mountJournalFull` answers `props.trip` with the archived recap card, so
    // the record has to reach the companion as STATE (its saved days) — the
    // companion is the journal's synthesis, never the recap.
    const recSide = recOv.querySelector('[data-je-em-side]');
    t.assert(recSide && recSide.innerHTML.indexOf('Trip Journal Companion') !== -1,
      'the side column stays the Trip Journal Companion over a record');
    t.assert(recSide && recSide.innerHTML.indexOf('jf-trip-summary') === -1,
      'the Trip Summary recap is NOT mounted in the side column');
    if (captured.keydown) captured.keydown({ key: 'Escape', stopPropagation() {} });
    t.assert(!bodyChildren.some((el) => el.className.indexOf('je-em') !== -1),
      'and it still closes');
    // THE RECORD IS THE WRITE-BACK TARGET (user request): without it the editor
    // saves to the live key only and a finished trip's edits never reach it.
    t.assert(editorCalls[0]._archiveEntry === archived,
      'the editor is handed the record as its write-back target');

    // THE PANEL THE CARD SHOWS IS THE LIVE EDITOR — and that editor must be
    // filled with the finished trip's saved log (user request). The finish
    // path writes the journal under `entry.journal`, so that record takes the
    // editor branch and its days are handed over as the editor state.
    const nested = { timestamp: 2, tripName: 'Sierra Sur', journal: { days: { D0: { notes: 'Cold night, warm pasta' } } } };
    editorCalls.length = 0;
    sb.window.journalOpenEditModal(atSlot, { trip: nested, _archiveEntry: nested });
    const nOv = bodyChildren.find((el) => el.className.indexOf('je-em') !== -1);
    t.assert(nOv, 'the modal opens over a record whose log lives under journal.days');
    t.assert(editorCalls.length === 1 && editorCalls[0].mode === 'edit',
      'and it mounts the LIVE editor — the panel the user asked to keep');
    t.assert(editorCalls[0].journal && editorCalls[0].journal.days &&
      editorCalls[0].journal.days.D0 &&
      editorCalls[0].journal.days.D0.notes === 'Cold night, warm pasta',
      'the editor receives the record journal as its state (got '
        + JSON.stringify(editorCalls[0].journal) + ')');
    t.assert(editorCalls[0]._archiveEntry === nested,
      'and the same record is the write-back target under journal.days');
    if (captured.keydown) captured.keydown({ key: 'Escape', stopPropagation() {} });

    // A RECORD WITH NO JOURNAL DAYS opens the same editor (empty, honestly) and
    // is still the write-back target, so the first edit CREATES the log in the
    // record instead of leaving it in the live key.
    const bare = { timestamp: 3, title: 'No log yet' };
    editorCalls.length = 0;
    sb.window.journalOpenEditModal(atSlot, { trip: bare, _archiveEntry: bare });
    t.assert(editorCalls.length === 1 && editorCalls[0].mode === 'edit' && !editorCalls[0].journal,
      'an empty record opens the same editor, with no seeded days');
    t.assert(editorCalls[0]._archiveEntry === bare,
      'and the empty record is still the write-back target');
    if (captured.keydown) captured.keydown({ key: 'Escape', stopPropagation() {} });
  });

  // Audit 2026-09 J5: _jfTT(en, es) routed through globalT(en) and a
  // 'jf.crew.you' dictionary key. globalT returns the KEY on a miss, and that
  // key exists in no dictionary, so every path returned `en` and the `es`
  // argument was dead — Spanish users saw "You". Locale now comes from the
  // canonical td_locale key, and the caller's Spanish string is used.
  await tester.group('JournalFullWidget.mjs: _jfTT honours Spanish from td_locale (audit 2026-09 J5)', (t) => {
    t.assert(/function _jfLocale\(/.test(mjsSrc), 'a locale resolver exists');
    t.assert(/localStorage\.getItem\('td_locale'\)/.test(mjsSrc),
      'the locale resolver reads the canonical td_locale key');
    t.assert(!/jf\.crew\.you/.test(mjsSrc),
      'the dead jf.crew.you dictionary lookup is gone');
    t.assert(!/function _jfTT\(en, es\)\s*\{[^}]*globalT\(en\)/.test(mjsSrc),
      '_jfTT no longer short-circuits through globalT(en)');

    // Behavioural: the helper must return the Spanish string under an 'es'
    // locale and the English one otherwise. Top-level functions in the
    // inlined source land on the sandbox global, so _jfTT is reachable.
    const es = buildSandbox({ localStorage: { td_locale: 'es' } });
    vm.runInContext(stripEsm(summaryWidgetSrc), es);
  vm.runInContext(stripEsm(mjsSrc), es);
    t.assert(typeof es._jfTT === 'function', '_jfTT is defined in the module scope');
    t.assert(es._jfTT('You', 'Tú') === 'Tú', 'Spanish locale returns the caller Spanish string');

    const en = buildSandbox({ localStorage: {} });
    vm.runInContext(stripEsm(summaryWidgetSrc), en);
  vm.runInContext(stripEsm(mjsSrc), en);
    t.assert(en._jfTT('You', 'Tú') === 'You', 'English locale (or no preference) returns English');
    t.assert(en._jfTT('You') === 'You', 'a missing Spanish string falls back to English');
  });

  // Audit 2026-09 J3: section completeness must come from the canonical model,
  // not a second hand-rolled predicate set with its own denominator.
  await tester.group('JournalFullWidget.mjs: completeness delegates to JournalService (audit 2026-09 J3)', (t) => {
    t.assert(/sectionStatusForDay/.test(mjsSrc),
      '_evaluateSectionsStatus calls JournalService.sectionStatusForDay');
    t.assert(!/var dM = !!/.test(mjsSrc) && !/var dW = !!/.test(mjsSrc),
      'the second hand-rolled predicate set is gone');
    t.assert(/return \{ items: \[\], completedCount: 0, total: 0 \}/.test(mjsSrc),
      'a missing bridge (pre-load race) reports nothing logged instead of guessing');
  });

  // User report (2026-09): "if hydration is filled in, that section says DONE
  // but the pill for it doesn't appear as complete". Two defects behind it —
  // the pills were numbered by their FILTERED index (so "7. Hydration" pointed
  // at #sec-7, the Weather article), and completeness counted only values the
  // user owns while the cards counted any value at all. Both are now the
  // canonical model: the anchor is the section's canonical number and the tick
  // follows claimPrefilledValues.
  await tester.group('section pills: canonical anchors + hydration ticks once the user supplies it', (t) => {
    const seedDay = {
      rating: 0, mood: '', sleep: '', energy: '',
      distance: '', elevation: '', movingTime: '',
      // A hydration PLAN the app seeded: present, but not the user's yet.
      waterConsumed: '2.5', electrolytes: '4',
      prefilled: { waterConsumed: '2.5', electrolytes: '4' },
      moments: [], links: [], tags: [], notes: '', crewMorale: '', crewNotes: '',
      actualCondition: '', actualMinTemp: '', actualMaxTemp: '', weatherNotes: '',
      plannedWeight: '', actualWeight: '', gearNotes: '',
    };
    const state = { version: 1, tripName: 'Pill Trip', activeDay: 'D0', days: { D0: seedDay } };
    // Two gated sections are OFF ahead of Hydration, which is exactly the state
    // that produced the mis-numbered pill (survivors renumbered 1..8).
    const pred = function (id) { return id !== 'adventureTeam' && id !== 'gearManager'; };

    function mountWith(store) {
      const sb = buildSandbox({
        localStorage: store,
        globals: { globalIsPluginEnabled: pred },
      });
      loadService(sb);
      vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
      const slot = buildMockSlot();
      // No mode/readOnly/trip: the LIVE companion view, which is the surface
      // that owns the quick-jump section pills.
      sb.window.mountJournalFull(slot, {});
      return { sb, html: slot._innerHTML };
    }

    const store = {};
    store[JOURNAL_KEY] = JSON.stringify(state);
    const first = mountWith(store);

    t.assert(first.html.indexOf('9. Hydration') !== -1,
      'Hydration is pill 9 (canonical), even with two sections gated off');
    t.assert(first.html.indexOf('data-jump-sec="sec-9"') !== -1,
      'its jump target is #sec-9 — the article the canvas actually renders');
    t.assert(first.html.indexOf('7. Hydration') === -1,
      'no renumbered "7. Hydration" pill');
    const wxPill = first.html.indexOf('data-jump-sec="sec-7"');
    t.assert(wxPill !== -1 &&
      /7\. Weather<\/span><\/button>/.test(first.html.slice(wxPill, wxPill + 220)),
      '#sec-7 is Weather, not Hydration');
    t.assert(first.html.indexOf('class="jf-sec-pill done" data-jump-sec="sec-9"') === -1,
      'the app-seeded plan alone does NOT tick Hydration (audit 2026-09 J2)');

    // The user supplies the water themselves → the section belongs to them.
    first.sb.window.JournalService.claimPrefilledValues(state.days.D0, ['waterConsumed']);
    store[JOURNAL_KEY] = JSON.stringify(state);
    const second = mountWith(store);
    t.assert(second.html.indexOf('class="jf-sec-pill done" data-jump-sec="sec-9"') !== -1,
      'after the user supplies the value, the Hydration pill reads complete');
    t.assert(second.html.indexOf('9. Hydration') !== -1 && second.html.indexOf('✓') !== -1,
      'and the pill renders its done mark');
  });

  // User request: the Active Trip's completion ring opens the journal AT the
  // section still missing ("6/9" should land on the section that makes it 7).
  // The host hands the panel a section id and the panel reuses the pills' ONE
  // jump — a host-supplied id becomes a CSS selector, so it is squeezed to the
  // anchor shape every section actually uses.
  await tester.group('mountJournalFull: props.jumpSec jumps to that section (one shared implementation)', (t) => {
    const state = { version: 1, tripName: 'Jump Trip', activeDay: 'D0', days: { D0: { moments: [], links: [] } } };
    const store = {};
    store[JOURNAL_KEY] = JSON.stringify(state);

    const scrolled = [];
    const selects = [];
    const target = {
      classList: { _c: { collapsed: true }, contains(c) { return !!this._c[c]; }, remove(c) { delete this._c[c]; } },
      querySelector() { return { setAttribute() {} }; },
      scrollIntoView(opts) { scrolled.push(opts); },
      style: {},
    };

    function mountWith(jumpSec) {
      const sb = buildSandbox({ localStorage: store });
      // The module calls these BARE (not via window), so they belong on the
      // sandbox global. rAF fires inline so the deferred jump is deterministic.
      sb.requestAnimationFrame = function (fn) { fn(); };
      sb.setTimeout = setTimeout;
      // The panel resolves a section against the DOCUMENT, so the sandbox's
      // own document answers — and records every selector it was asked for.
      sb.document.querySelector = function (sel) { selects.push(sel); return target; };
      loadService(sb);
      vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
      const props = {};
      if (jumpSec) props.jumpSec = jumpSec;
      sb.window.mountJournalFull(buildMockSlot(), props);
      return sb;
    }

    mountWith('sec-2');
    t.assert(selects.indexOf('#sec-2') !== -1,
      'the host section is resolved as its canonical anchor, got ' + JSON.stringify(selects));
    t.assert(scrolled.length === 1 && scrolled[0] && scrolled[0].block === 'center',
      'the section is scrolled into view (the pill behaviour, reused)');
    t.assert(target.classList.contains('collapsed') === false,
      'a collapsed section is expanded before it is shown');

    // A host id is NOT trusted as a selector: anything outside the anchor shape
    // is squeezed out before it reaches querySelector.
    selects.length = 0;
    mountWith('#sec-7 .evil');
    t.assert(selects.length === 0 || selects.every(function (s) {
      return s === '#sec-7evil';
    }), 'a host id cannot smuggle selector syntax, got ' + JSON.stringify(selects));

    // No props.jumpSec → no jump at all (a plain open, not a jump to nowhere).
    selects.length = 0;
    mountWith(null);
    t.assert(selects.indexOf('#sec-2') === -1 && selects.indexOf('#sec-7') === -1,
      'opening without a target never jumps');
  });

  // User request (2026-09-18): "if no pitch or gear plugins enabled or used
  // during the trip do not export that info" + "we need to export the conditions
  // per each day" + the day's date on the PDF's day pill.
  await tester.group('journal PDF payload: plugin-gated sections, per-day conditions, day date', (t) => {
    const journal = {
      version: 1, tripName: 'Gated Trip', activeDay: 'D0',
      days: {
        D0: {
          distance: '12.4', elevation: '820', movingTime: '5.5',
          actualWeight: '8.4', gearNotes: 'strap frayed', plannedWeight: '8.0',
          pitchGround: 'soft', pitchWind: 'sheltered', pitchNotes: 'slept well',
          crewNotes: 'kept pace',
          predictedCondition: 'Clear', predictedMinTemp: '4', predictedMaxTemp: '19',
          actualCondition: 'Partly cloudy', actualMinTemp: '6', actualMaxTemp: '17',
          weatherNotes: 'wind picked up after noon',
          moments: [], tags: [], links: [], notes: '',
        },
      },
    };
    // The pitch snapshot the pitch page composes from (it belongs to the pitch
    // guide, not the journal).
    const trip = { startDate: '2026-09-19T07:00', days: journal.days, pitch: { score: 8, temp: 12, wind: 4, rain: 0 } };

    function payloadWith(predicate) {
      const sb = buildSandbox({
        localStorage: { td_active_trip_journal: JSON.stringify(journal) },
        globals: { globalIsPluginEnabled: predicate },
      });
      loadService(sb);
      vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
      return sb._jfJournalPdfPayload(journal, trip);
    }

    const allOn = payloadWith(function () { return true; });
    const labels = (p) => p.days[0].rows.map(function (r) { return r[0]; }).join('|');
    const notes = (p) => p.days[0].extraNotes.map(function (r) { return r[0]; }).join('|');

    // Everything on: the day carries the plan, the actual, and both note sets.
    t.assert(labels(allOn).indexOf('Pack weight') !== -1, 'gear on: the pack weight row renders');
    t.assert(labels(allOn).indexOf('Ground comfort') !== -1, 'pitch on: the camp-comfort rows render');
    t.assert(notes(allOn).indexOf('Gear notes') !== -1, 'gear on: gear notes render');
    t.assert(notes(allOn).indexOf('Pitch notes') !== -1, 'pitch on: pitch notes render');
    t.assert(allOn.pitch && allOn.pitch.score === 8,
      'pitch on: the pitch page payload is passed through');

    // Pitch + gear off: their rows are gone, and the pitch page payload with them.
    const gated = payloadWith(function (id) { return id !== 'pitch' && id !== 'gearManager'; });
    t.assert(labels(gated).indexOf('Pack weight') === -1, 'gear off: no pack-weight row');
    t.assert(labels(gated).indexOf('Ground comfort') === -1, 'pitch off: no camp-comfort row');
    t.assert(labels(gated).indexOf('Wind shelter') === -1, 'pitch off: no wind-shelter row');
    t.assert(notes(gated).indexOf('Gear notes') === -1, 'gear off: no gear notes');
    t.assert(notes(gated).indexOf('Pitch notes') === -1, 'pitch off: no pitch notes');
    t.assert(gated.pitch === null, 'pitch off: no pitch page in the pack');

    // The user's OWN notes and per-day weather survive the gating (they are the
    // journal's own content, not another surface's).
    t.assert(notes(gated).indexOf('Crew notes') !== -1, 'crew notes are the user\'s own — kept');
    t.assert(notes(gated).indexOf('Weather notes') !== -1, 'weather notes kept');
    const gl = labels(gated);
    t.assert(gl.indexOf('Forecast conditions') !== -1 && gl.indexOf('Forecast low') !== -1 &&
      gl.indexOf('Forecast high') !== -1, 'the day exports its forecast (conditions/low/high)');
    t.assert(gl.indexOf('Conditions') !== -1 && gl.indexOf('Night low') !== -1 &&
      gl.indexOf('Day high') !== -1, 'and its actual conditions');

    // The day pill carries the calendar date, from the shared seam.
    t.assert(allOn.days[0].meta === 'Sat 19', 'the PDF day pill shows Sat 19 for D0');
    const noStart = payloadWith(function () { return true; }); // same trip → same date
    t.assert(noStart.days[0].meta === 'Sat 19', 'and it is stable across reads');
    // THE RECORD'S FORECAST, when the journal day never stored it. The PDF used
    // to read the day's `predicted*` rows only, so a trip whose forecast lived
    // in the archived record printed no forecast at all (user request: "carry
    // the trip forecast into … the PDF export"). The resolver reads the record.
    const bareJournal = { version: 1, activeDay: 'D0', days: { D0: { notes: 'no journal forecast' } } };
    const recordedTrip = {
      title: 'Recorded Trip',
      days: { D0: { notes: 'no journal forecast' } },
      missionParams: { weather: { days: { D0: { condition: 'Rainy', low: 5, high: 12 } } } },
    };
    const sbRec = buildSandbox({ localStorage: {} });
    loadService(sbRec);
    vm.runInContext(stripEsm(summaryWidgetSrc), sbRec);
  vm.runInContext(stripEsm(mjsSrc), sbRec);
    const recRows = sbRec._jfJournalPdfPayload(bareJournal, recordedTrip).days[0].rows;
    const rowOf = (label) => (recRows.filter((r) => r[0] === label)[0] || [])[1] || '';
    t.assert(rowOf('Forecast conditions') === 'Rainy' && /5/.test(rowOf('Forecast low'))
      && /12/.test(rowOf('Forecast high')),
      'a forecast stored in the archived RECORD — not in the journal day — reaches the PDF (got '
      + JSON.stringify(recRows) + ')');

    const sbNoSvc = buildSandbox({ localStorage: {} });
    vm.runInContext(stripEsm(summaryWidgetSrc), sbNoSvc);
  vm.runInContext(stripEsm(mjsSrc), sbNoSvc);
    const bare = sbNoSvc._jfJournalPdfPayload(journal, { days: journal.days });
    t.assert(bare.days[0].meta === '', 'no start + no service bridge → no fabricated date pill');
  });

  // ── Session isolation: browsing an ARCHIVED trip must not write the live
  // journal, and the Edit Journal modal belongs to the surface that opened it.
  // `state` here is the LIVE trip's journal (td_active_trip_journal), so a
  // day-pill switch while Trip Details shows a closed trip used to stamp that
  // browsed day onto the current session — which then opened on it.
  await tester.group('archived trip: day switching never writes the live journal', (t) => {
    const liveJournal = {
      version: 1,
      tripName: 'LIVE trip',
      tripDesc: '',
      tripPhotoUrl: '',
      activeDay: 'D0',
      days: { D0: { notes: 'live notes' }, D1: { notes: 'live day 2' } },
    };

    function mountWithPills(props, store) {
      const sb = buildSandbox({ localStorage: store });
      vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
      const pills = [];
      // querySelectorAll is the only way the widget reaches its day pills; make
      // [data-jfs-day] return one fake button per pill so the click wiring runs.
      const slot = buildMockSlot({
        querySelectorAll(sel) {
          if (sel !== '[data-jfs-day]') return [];
          if (!pills._built) {
            pills._built = true;
            const re = /data-jfs-day="([^"]+)"/g;
            let m;
            while ((m = re.exec(this._innerHTML)) !== null) {
              const key = m[1];
              const btn = {
                getAttribute: (a) => (a === 'data-jfs-day' ? key : null),
                _click: null,
                addEventListener: (type, fn) => { if (type === 'click') btn._click = fn; },
              };
              pills.push(btn);
            }
          }
          return pills;
        },
      });
      sb.window.mountJournalFull(slot, props);
      return { sb, slot, pills };
    }

    // ARCHIVED (props.trip) — the archived trip carries D1, the live journal D0.
    const archivedTrip = {
      name: 'Closed Trip',
      activity: 'hike',
      days: { D1: { notes: 'archived notes' } },
    };
    // Day pills live on the JOURNAL tab (the default historical tab is
    // Briefing), so the archived mount opens it explicitly.
    const archivedStore = { td_active_trip_journal: JSON.stringify(liveJournal) };
    const a = mountWithPills({ mode: 'summary', readOnly: true, trip: archivedTrip, tab: 'journal' }, archivedStore);
    t.assert(a.pills.length >= 1 && typeof a.pills[0]._click === 'function',
      'the archived summary wires its day pills');
    a.pills[0]._click();
    const afterArchived = JSON.parse(archivedStore.td_active_trip_journal);
    t.assert(afterArchived.activeDay === 'D0',
      'the live journal\'s activeDay is untouched by an archived day switch');
    t.assert(afterArchived.tripName === 'LIVE trip', 'the live journal is otherwise unchanged');
    t.assert(a.slot._innerHTML.indexOf('archived notes') !== -1,
      'the archived day renders the trip\'s own notes, not the live journal\'s');
    t.assert(a.slot._innerHTML.indexOf('Closed Trip') !== -1,
      'the archived summary carries the browsed trip\'s name');

    // LIVE (no trip) — the same click DOES persist the chosen day (positive
    // control: the guard must not disable the live behaviour).
    const liveStore = { td_active_trip_journal: JSON.stringify(liveJournal) };
    const b = mountWithPills({ mode: 'summary', readOnly: true, trip: null, tab: 'journal' }, liveStore);
    const d1 = b.pills.filter((p) => p.getAttribute('data-jfs-day') === 'D1')[0] || b.pills[0];
    d1._click();
    t.assert(JSON.parse(liveStore.td_active_trip_journal).activeDay === 'D1',
      'a live day switch still persists the chosen day');
  });

  await tester.group('Edit Journal modal: only its opening surface may close it', (t) => {
    // The modal is page-level (one at a time) but its teardown re-mounts its
    // SOURCE slot, so an unrelated journal surface unmounting must leave it be.
    const bodyChildren = [];
    const makeEl = () => ({
      className: '',
      innerHTML: '',
      style: {},
      setAttribute() {},
      addEventListener() {},
      querySelector() { return { addEventListener() {}, focus() {} }; },
    });
    const doc = {
      body: {
        appendChild: (n) => { bodyChildren.push(n); },
        removeChild: (n) => { const i = bodyChildren.indexOf(n); if (i >= 0) bodyChildren.splice(i, 1); },
      },
      createElement: makeEl,
      head: { appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
    };
    const liveJournal = {
      version: 1,
      tripName: 'LIVE trip',
      tripDesc: '',
      tripPhotoUrl: '',
      activeDay: 'D0',
      days: { D0: {} },
    };
    const sb = buildSandbox({ localStorage: { td_active_trip_journal: JSON.stringify(liveJournal) } });
    sb.document = doc;
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);

    const owner = buildMockSlot();
    const other = buildMockSlot();
    t.assert(sb.window.journalOpenEditModal(owner, {}) === true, 'the modal opens for the owner surface');
    t.assert(bodyChildren.length === 1, 'modal mounted on <body>');

    sb.window.unmountJournalFull(other);
    t.assert(bodyChildren.length === 1, 'an unrelated surface\'s unmount leaves the modal open');

    sb.window.unmountJournalFull(owner);
    t.assert(bodyChildren.length === 0, 'the owner\'s unmount closes its modal (no orphaned body node)');
  });

  await tester.group('place-name reading is delegated to the ONE owner (Journal)', (t) => {
      // ── Place-name readers read through the ONE owner (migration group) ─────────
      // Four surfaces used to answer "is this a coordinate pair?" with a private
      // regex each, under four different rules, so the same home base printed as
      // "My Location" on one surface and as raw numbers on another. All four now
      // hand the DECISION to `RouteUiHelpers` and keep only their own presentation
      // (rounding, range guard, role) local.
      //
      // These pin the DELEGATION, not the answer: the owner is stubbed with a
      // sentinel, so no local re-implementation of the parse could produce it. The
      // stub is also the only way to pin the case that motivated the migration —
      // "40.4168 -3.7038", SPACE separated, which the private copies rejected and
      // every other surface reads as coordinates.
      const extractPlaceHelper = (src, name) => {
        const i = src.indexOf('function ' + name + '(');
        if (i < 0) throw new Error(name + ' not found');
        let depth = 0;
        for (let k = src.indexOf('{', i); k < src.length; k++) {
          if (src[k] === '{') depth++;
          else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); }
        }
        throw new Error('unbalanced braces in ' + name);
      };
      const loadPlaceHelper = (file, name, owner) => {
        const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
        const seen = [];
        const ctx = {
          console: console,
          String: String, Math: Math, isNaN: isNaN, parseFloat: parseFloat,
          Object: Object, Array: Array,
          window: {
            RouteUiHelpers: {
              coordinatePair: function (v) { seen.push(v); return owner(v); },
              tripPlaceLabel: function (v, role) { seen.push([v, role]); return owner(v, role); },
            },
          },
        };
        vm.createContext(ctx);
        vm.runInContext(extractPlaceHelper(src, name) + '\n__out = ' + name + ';', ctx);
        return { fn: ctx.__out, seen: seen };
      };
      const SPACE_SEPARATED = '40.4168 -3.7038';
      const pairOwner = function (v) {
        return String(v).trim() === SPACE_SEPARATED ? { lat: 1.23456, lon: -2.34567 } : null;
      };
      // Journal: the briefing's coordinate label rounds the OWNER's answer to 2dp.
      {
        const widget = path.join(__dirname, 'JournalFullWidget.mjs');
        const h = loadPlaceHelper(widget, '_jfCoordLabel', pairOwner);
        const out = h.fn(SPACE_SEPARATED);
        t.assert(out === '1.23, -2.35',
          'a space-separated pair reads as a pair, rounded to the briefing\'s 2dp (got ' + out + ')');
        t.assert(h.seen.length === 1 && h.seen[0] === SPACE_SEPARATED,
          'the RAW string reaches the owner unfiltered — a local pre-filter is the bug (got ' + JSON.stringify(h.seen) + ')');
        t.assert(h.fn('Buitrago del Lozoya') === '',
          'a real place name is not a coordinate, so the caller falls through to it');
        t.assert(h.fn('91.0, 181.0') === '',
          'the range guard stays local: an out-of-range pair is not a place to reformat');
    const g = loadPlaceHelper(widget, '_jfCoordLabel', function () { return null; });
    t.assert(g.fn('anything') === '',
      'with no owner answer the briefing claims no coordinates (never a private fallback rule)');
      }
  });

  await tester.group('summary facts: start point, forecast rows, insight timestamp', (t) => {
    // Three user reports in one group, because they are one card surface:
    //   - the Route card said "No route recorded" over a trip with a MANDATORY
    //     origin (the one fact it always has);
    //   - Trip Facts printed dashes for the activity/ascent the record carried;
    //   - the Briefing tab had no forecast card, and Trip Insight never said
    //     WHEN the trip ran.
    const sb = buildSandbox({ localStorage: {} });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    const trip = {
      name: 'Ridge Loop',
      activity: 'Hike',
      km: 22.4,
      ascent: 940,
      origin: 'Puerto de la Ragua',
      destination: 'Refugio de Poqueira',
      startTs: Date.parse('2026-10-01T06:30:00Z'),
      completedAt: Date.parse('2026-10-02T17:05:00Z'),
      score: 85,
      advisories: [{ label: 'Cold temperatures — feels like 5°C', severity: 'high', icon: '🚩' }],
      weather: {
        current: { temp: 14, condition: 'Clear' },
        days: [
          { peak: { temp: 21, wind: 30, gust: 55, rainPct: 10, precipMm: 2.4 }, cold: { temp: 9 } },
          { peak: { temp: 18, wind: 35, rainPct: 55 }, cold: { temp: 7 } },
        ],
      },
      waypoints: [{ name: 'Mirador', lat: 37.02, lng: -3.1 }, { name: 'Fuente', lat: 37.05, lng: -3.14 }],
    };
    const briefSlot = buildMockSlot();
    sb.window.mountJournalFull(briefSlot, { mode: 'summary', readOnly: true, trip });
    const routeSlot = buildMockSlot();
    sb.window.mountJournalFull(routeSlot, { mode: 'summary', readOnly: true, trip, tab: 'route' });
    const all = briefSlot._innerHTML + routeSlot._innerHTML;

    t.assert(all.indexOf('🚩 Start') !== -1 && all.indexOf('Puerto de la Ragua') !== -1,
      'the Route card leads with the trip\'s start point');
    t.assert(all.indexOf('No route recorded') === -1,
      'a trip with an origin never claims that no route was recorded');
    t.assert(all.indexOf('🏁 Destination') !== -1 && all.indexOf('Refugio de Poqueira') !== -1,
      'the destination renders when the record carries one');

    // ── A dashboard quick trip archives the place in its DESCRIPTION line
    //    ("Walk · Ciudad Real, ES") — the Route card used to answer "No route
    //    recorded" over it (user report: "at least it should show the start
    //    location of the trip").
    const descOnly = { name: 'Leisurely Walk', activity: 'walk', desc: 'Walk · Ciudad Real, ES' };
    const descSlot = buildMockSlot();
    sb.window.mountJournalFull(descSlot, {
      mode: 'summary', readOnly: true, trip: descOnly, tab: 'route'
    });
    const descHtml = descSlot._innerHTML;
    t.assert(descHtml.indexOf('No route recorded') === -1
      && descHtml.indexOf('🚩 Start') !== -1 && descHtml.indexOf('Ciudad Real, ES') !== -1,
      'a record whose only place is its <Activity> · <Place>, <REGION> line still names the start');
    // …and a free-text description is NOT belief: a sentence is not a location.
    const proseSlot = buildMockSlot();
    sb.window.mountJournalFull(proseSlot, {
      mode: 'summary', readOnly: true, tab: 'route',
      trip: { name: 'Loop', desc: 'Great day · no rain, windy and calm' }
    });
    t.assert(proseSlot._innerHTML.indexOf('🚩 Start') === -1
      && proseSlot._innerHTML.indexOf('No route recorded') !== -1,
      'a description that is prose is not turned into a start point');

    t.assert(all.indexOf('Forecast') !== -1 && all.indexOf('21°') !== -1 && all.indexOf('9°') !== -1,
      'the forecast card prints each day\'s high and low');
    t.assert(all.indexOf('30 km/h') !== -1 && all.indexOf('55%') !== -1,
      'wind and rain come from the archived payload');
    t.assert(all.indexOf('gusts 55') !== -1,
      'gusts ride beside the wind speed (a gusty 30 is not a steady 30)');
    t.assert(all.indexOf('2.4 mm') !== -1,
      'the rain amount rides beside the chance (10% of nothing is nothing)');

    // ONE-ROW FALLBACK: a record with only the trip snapshot still gets a
    // Forecast card, labelled as the trip's day.
    const snapSlot = buildMockSlot();
    sb.window.mountJournalFull(snapSlot, {
      mode: 'summary', readOnly: true,
      trip: { name: 'Snapshot only', weather: { current: { temp: 14, lo: 6, condition: 'Clear', wind: 28, gust: 61, rainPct: 10, precipMm: 1.2 } } },
    });
    const snapHtml = snapSlot._innerHTML;
    t.assert(snapHtml.indexOf('Forecast') !== -1 && snapHtml.indexOf('Trip day') !== -1,
      'a snapshot-only record still renders a forecast row');
    t.assert(snapHtml.indexOf('14°') !== -1 && snapHtml.indexOf('6°') !== -1,
      '…carrying the snapshot\'s own high and low');
    t.assert(snapHtml.indexOf('gusts 61') !== -1 && snapHtml.indexOf('1.2 mm') !== -1,
      '…and its gusts and rain amount');

    t.assert(all.indexOf('+940 m') !== -1,
      'Trip Facts reads the archived ascent (not the "—" the second chain spelling produced)');
    t.assert(all.indexOf('When') !== -1 && (all.indexOf('svgCalendar') !== -1 || all.indexOf('📅') !== -1),
      'Trip Insight states when the trip ran');
  });

  await tester.group('achievements are the trip\'s own, and records are its numbers', (t) => {
    const sb = buildSandbox({ localStorage: {} });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    // Two earned badges: one inside the trip window, one months before it. The
    // card must list the first and not claim the second.
    sb.window.AchievementRepository = {
      getAll: () => ([{
        id: 'first_trip', name: 'First Steps', emoji: '🥾', earned: true,
        earnedAt: '2026-10-01T18:00:00Z',
      }, {
        id: 'hundred_km', name: 'Century Club', emoji: '💯', earned: true,
        earnedAt: '2026-01-05T10:00:00Z',
      }, {
        id: 'pioneer', name: 'Pioneer', emoji: '🏆', earned: false, earnedAt: null,
      }]),
    };
    const trip = {
      name: 'Ridge Loop', km: 22.4, ascent: 940, durationDays: 2,
      startTs: Date.parse('2026-10-01T06:30:00Z'),
      completedAt: Date.parse('2026-10-02T17:05:00Z'),
    };
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary', readOnly: true, trip });
    const html = slot._innerHTML;
    t.assert(html.indexOf('First Steps') !== -1,
      'a badge earned during the trip is listed');
    t.assert(html.indexOf('Century Club') === -1,
      'a badge earned before the trip is NOT claimed as this trip\'s');
    t.assert(html.indexOf('1 on this trip') !== -1,
      'the card states how many this trip earned');
    t.assert(html.indexOf('Trip records') !== -1 && html.indexOf('Time on trail') !== -1,
      'the records card states the time spent on the trail');
    t.assert(html.indexOf('22.4 km') !== -1 && html.indexOf('+940 m') !== -1,
      '…and the distance and ascent the record carries');

    // A record that earned nothing says so instead of listing the account.
    const noneSlot = buildMockSlot();
    sb.window.mountJournalFull(noneSlot, {
      mode: 'summary', readOnly: true,
      trip: { name: 'Quiet one', startTs: Date.parse('2026-11-01T06:00:00Z'), completedAt: Date.parse('2026-11-01T18:00:00Z') },
    });
    t.assert(noneSlot._innerHTML.indexOf('No badge was earned on this trip') !== -1,
      'a dated record with nothing earned says exactly that');
    t.assert(noneSlot._innerHTML.indexOf('First Steps') === -1,
      '…and does not fall back to the account\'s badge list');
  });

  // THE SUMMARY IS CORE (user request): the trip recap renders with the journal
  // plugin OFF. The toggle withdraws the journal's own surfaces — the live
  // editor, the companion, the Journal tab — never the trip's record.
  await tester.group('the trip summary survives the journal plugin being off', (t) => {
    const sb = buildSandbox({ localStorage: {} });
    vm.runInContext(stripEsm(summaryWidgetSrc), sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.globalIsPluginEnabled = function (id) { return id !== 'journal'; };

    const live = buildMockSlot();
    sb.window.mountJournalFull(live, { mode: 'summary' });
    t.assert(live._innerHTML.indexOf('jf-trip-summary') !== -1,
      'the summary card renders with the journal plugin off');

    const arch = buildMockSlot();
    sb.window.mountJournalFull(arch, { mode: 'summary', readOnly: true, trip: { name: 'Ridge', days: { D1: {} } } });
    t.assert(arch._innerHTML.indexOf('jf-trip-summary') !== -1,
      'an archived summary renders too — it is the record, not the journal');
    t.assert(arch._innerHTML.indexOf('data-jfd-tab="journal"') === -1,
      '…and its Journal tab is the part that goes away');

    const editor = buildMockSlot();
    sb.window.mountJournalFull(editor, { mode: 'edit' });
    t.assert(editor._innerHTML.indexOf('jf-trip-summary') === -1,
      'the live journal editor still withdraws with the plugin off');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
}

runTests();
