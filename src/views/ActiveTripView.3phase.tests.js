/**
 * Focused production contract tests for ActiveTripView's three-phase hero.
 * Run with: node src/views/ActiveTripView.3phase.tests.js
 */
const fs = require('fs');
const vm = require('vm');

function makeSandbox(draft, confirm) {
  const store = {
    td_shell_designer_draft: JSON.stringify(draft || {}),
    td_active_trip_confirm_state: JSON.stringify(confirm || {
      weatherConfirmed: false,
      packedComplete: false,
      hazardsAcknowledged: false,
      tripState: 'pre-deploy',
    }),
  };
  const localStorage = {
    getItem: (key) => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
  };
  const toasts = [];
  let modal = null;
  const window = {
    localStorage,
    __lsStore: store,
    __atListenerRegistered: true,
    globalShowToast: (title, message) => toasts.push({ title, message }),
    globalShowDeleteConfirmModal: (options) => { modal = options; },
    globalShowPanel: () => {},
    globalShellMode: null,
    addEventListener: () => {},
    matchMedia: () => ({ matches: true }),
    scrollTo: () => {},
  };
  const document = { getElementById: () => null, querySelector: () => null };
  const sandbox = { window, document, console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  const source = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  vm.runInContext(source.replace(/^\s*export\s+/gm, ''), sandbox);
  return { sandbox, window, store, toasts, get modal() { return modal; } };
}

function assert(condition, message) {
  if (!condition) throw new Error('FAIL: ' + message);
  process.stdout.write('✓ ' + message + '\n');
}

// The roadmap has exactly three mandatory phase labels in the source template.
const source = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
const journalSource = fs.readFileSync(__dirname + '/widgets/JournalWidget.mjs', 'utf8');
// The roadmap shows exactly three numbered milestone stations: each step
// has a circular node (.ha-node) with a numbered badge (.ha-index 01/02/03)
// and the label sits below it (mockup .road-node / .road-index / .step-label).
assert(source.includes('<span class="ha-index">01</span>') &&
  source.includes('<span class="ha-index">02</span>') &&
  source.includes('<span class="ha-index">03</span>'),
  'hero roadmap nodes carry numbered badges (01 / 02 / 03)');
assert(source.includes('>Brief<') && source.includes('>On Trail<') && source.includes('>Wrap<'),
  'hero template names Brief, On Trail, and Wrap below the numbered nodes');
assert(source.includes('id="sc-gear"') && source.includes('id="sc-journal"'),
  'hero exposes Gear and Journal as cross-phase tools');
assert(source.includes("mode: 'summary'") && source.includes('activeTripSummary: true'),
  'Active Trip canvas widgets opt into read-only summary mode');
assert(source.includes('gearPackOpenEditModal(gearSlot') && source.includes("globalShowPanel('journal'") &&
  journalSource.includes("mode: 'edit'") && journalSource.includes('activeTripSummary'),
  'Gear and Journal edits route to their existing full-panel owners');
assert(source.includes('journalOpenEditModal(journalTarget') && source.includes('jeRestoreProps'),
  'journal tool opens the full-screen Edit Journal modal (mirrors the Gear Pack edit modal)');
assert(source.includes("typeof window.journalOpenEditModal === 'function'"),
  'journal modal path guards on the global existing (early-boot fallback keeps the side panel)');
assert(source.includes('data-at-locked-forecast-mount') && source.includes('data-at-locked-insights-mount'),
  'locked Briefing opens Forecast Detail and Trip Insights & Warnings');
// Triggers pop anchors INSIDE the head (at-triggers-wrap is the button's
// position:relative parent): absolute top:100% drops it under the button.
// A pop positioned against the whole .at-side-briefing panel would render
// below the entire panel — the reported "button doesn't work" bug.
const triggersIdx = source.indexOf('at-triggers-wrap');
const popIdx = source.indexOf('at-triggers-pop');
assert(triggersIdx !== -1 && popIdx !== -1 && triggersIdx < popIdx &&
  popIdx < source.indexOf('at-side-briefing-content'),
  'Triggers pop sits inside the head wrap (anchored to the button), before the briefing content');
const railSource = fs.readFileSync(__dirname + '/../shell/chrome/RailMounts.mjs', 'utf8');
assert(railSource.includes("DEPLOYED_PRIMARY_TAB_IDS = ['briefing', 'active', 'summary']"),
  'sidebar keeps exactly the mandatory journey tabs (Briefing / Active / Wrap) as primary');
// The tool list is allowed to GROW (the Map tool joined it), so pin the
// separation instead of an exact string: every tool id is present and no
// journey tab leaks into the optional group.
const railToolIds = (() => {
  const m = railSource.match(/DEPLOYED_TOOL_TAB_IDS = \[([^\]]*)\]/);
  if (!m) return [];
  return m[1].split(',').map(function (s) { return s.trim().replace(/'/g, ''); }).filter(Boolean);
})();
assert(['gear-checklist', 'journal', 'pitch'].every(function (id) { return railToolIds.indexOf(id) !== -1; }) &&
  !railToolIds.some(function (id) { return ['briefing', 'active', 'summary'].indexOf(id) !== -1; }),
  'sidebar separates the mandatory journey from optional Gear/Journal/Pitch tools');
assert(!source.includes('at-journal-nudge') && !source.includes('at-wrap-audit'),
  'the legacy Journal nudge and Wrap audit blocks are removed (the Wrap hub owns the finish checklist)');
assert(source.includes('at-wrap-hub'), 'hero hosts the Wrap hub for the finished-trip checklist');
assert(!source.includes('data-rm-step="gear"') && !source.includes('data-rm-step="trail"'),
  'mounted hero template contains no Gear or Journal roadmap nodes');
assert(source.includes('packedComplete = true') && source.includes('Gear is a tool, not a phase gate'),
  'Gear remains a tool and its existing completion seam is retained');

let ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' });
assert(JSON.stringify(ctx.window.atStepOrderKeys()) === JSON.stringify(['weather', 'ontrail', 'summary']),
  'canonical roadmap order is Brief → On Trail → Wrap');
assert(ctx.window.atResolveActiveStep() === 'weather', 'pre-deploy trips resolve to Brief');
assert(!ctx.window.atIsStepBackLocked('weather'), 'current Brief is not back-locked');

ctx.window.globalConfirmWeather();
let state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.weatherConfirmed === true && state.tripState === 'pre-deploy',
  'forecast confirmation is explicit and does not start the trip');
ctx.window.globalDeployMission();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.tripState === 'active', 'Start Trip enters the active state');
assert(ctx.window.atResolveActiveStep() === 'ontrail', 'active trips resolve to On Trail');
assert(ctx.window.atIsStepBackLocked('weather'), 'completed Brief is back-locked after departure');
assert(!ctx.window.atIsStepBackLocked('ontrail'), 'current On Trail is not back-locked');
assert(ctx.window.atStepOrderKeys().length === 3, 'tool surfaces do not add roadmap phases');

// Zero hazards auto-satisfy the Brief step (production rule — no confirm
// dialog for a clear forecast), so Starting DOES depart from pre-deploy.
ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' });
ctx.window.globalDeployMission();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.tripState === 'active' && state.weatherConfirmed === true,
  'zero-hazard trips auto-satisfy the Brief step — Start Trip proceeds');
// The REAL bypass protection: RED/unacknowledged hazards block Start and
// open the hazard-review surface instead (never silently starts).
ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'high' });
ctx.window.globalDeployMission();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.tripState === 'pre-deploy' && ctx.modal !== null,
  'Start Trip cannot bypass hazard acknowledgment (RED opens the review surface)');

ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'high', durationDays: 1 });
assert(ctx.window.atDeriveAdvisories({ intensity: 'high' }).some((item) => item.severity === 'high'), 'high conditions derive a RED advisory');
assert(ctx.window.atHasRedHazards() === true, 'high conditions are classified as RED by the production gate');
assert(ctx.window.atHazardsNeedAcknowledgement() === true, 'RED conditions are unacknowledged initially');
ctx.window.atReviewHazards();
assert(ctx.modal && /hazards/i.test(ctx.modal.title), 'RED conditions open the hazard acknowledgment surface');
assert(JSON.parse(ctx.store.td_active_trip_confirm_state).hazardsAcknowledged !== true,
  'opening RED review does not acknowledge hazards');
ctx.modal.onConfirm();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.hazardsAcknowledged === true && state.hazardFingerprint,
  'hazard acknowledgment persists the reviewed advisory fingerprint');
assert(state.weatherConfirmed === true,
  'the combined RED action explicitly confirms the forecast too');
ctx.window.globalDeployMission();
assert(JSON.parse(ctx.store.td_active_trip_confirm_state).tripState === 'active',
  'RED flow starts after the labeled acknowledge-and-confirm action');
assert(ctx.window.atIsStepBackLocked('weather'), 'RED departure still back-locks Brief');

ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' }, { weatherConfirmed: true, packedComplete: false, tripState: 'active' });
ctx.window.globalFinishMission = () => {};
assert(ctx.window.atResolveActiveStep() === 'ontrail', 'live state remains On Trail regardless of Gear readiness');
assert(JSON.parse(ctx.store.td_active_trip_confirm_state).packedComplete === false,
  'missing Gear readiness does not alter the phase state');

// Hero tools are plugin-gated (user report): the Journal chip must only
// render when the journal plugin is enabled, the Gear chip only with
// gearManager. Disabled plugins hide the chip — a tool that cannot open
// never teases the user. Mirrors the optional sidebar sections.
{
  const gctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' });
  gctx.window.globalIsPluginEnabled = (id) => id !== 'journal';
  const styles = {};
  const mkEl = (id) => {
    styles[id] = { display: '' };
    return {
      id,
      style: styles[id],
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute() {},
      getAttribute: (k) => (k === 'data-wired-tool' ? '' : null),
    };
  };
  const canvas = {
    querySelector(sel) {
      if (sel === '#sc-gear') return mkEl('sc-gear');
      if (sel === '#sc-journal') return mkEl('sc-journal');
      if (sel === '#at-hero-tools') return mkEl('at-hero-tools');
      if (sel === '.hf-tool-sep') return mkEl('hf-tool-sep');
      if (sel === '[data-bind="at-hero-gear-status"]') return { set textContent(_v) {} };
      if (sel === '[data-bind="at-hero-journal-status"]') return { set textContent(_v) {} };
      return null;
    },
  };
  gctx.window.atHydrateHeroTools(canvas);
  assert(styles['sc-gear'].display !== 'none', 'Gear chip stays visible with gearManager enabled');
  assert(styles['sc-journal'].display === 'none', 'Journal chip hidden when the journal plugin is disabled');
  assert(styles['at-hero-tools'].display !== 'none', 'tool cluster stays when at least one tool is enabled');

  const gctx2 = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' });
  gctx2.window.globalIsPluginEnabled = (id) => id !== 'journal' && id !== 'gearManager';
  const styles2 = {};
  const mkEl2 = (id) => {
    styles2[id] = { display: '' };
    return { id, style: styles2[id], classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, getAttribute: () => null };
  };
  const canvas2 = {
    querySelector(sel) {
      if (sel === '#sc-gear') return mkEl2('sc-gear');
      if (sel === '#sc-journal') return mkEl2('sc-journal');
      if (sel === '#at-hero-tools') return mkEl2('at-hero-tools');
      if (sel === '.hf-tool-sep') return mkEl2('hf-tool-sep');
      return null;
    },
  };
  gctx2.window.atHydrateHeroTools(canvas2);
  assert(styles2['sc-gear'].display === 'none' && styles2['sc-journal'].display === 'none',
    'both tool chips hidden when both plugins are disabled');
  assert(styles2['at-hero-tools'].display === 'none' && styles2['hf-tool-sep'].display === 'none',
    'cluster + separator collapse when no tool can open');
}

process.stdout.write('All focused three-phase Active Trip tests passed.\n');
