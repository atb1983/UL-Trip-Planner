/**
 * Focused production contract tests for ActiveTripView's three-phase hero.
 * Run with: node src/views/ActiveTripView.3phase.tests.js
 */
const fs = require('fs');
const vm = require('vm');

function makeSandbox(draft, confirm, weather) {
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
  // A RED forecast, only where a test needs one: the hazard gate is what the
  // assertion is about, and with no weather service the view (correctly) finds
  // no advisories and Start Trip proceeds — so the case would pass vacuously.
  if (weather) window.__tdWeatherService = { getWeatherData: () => weather };
  const document = { getElementById: () => null, querySelector: () => null };
  const sandbox = { window, document, console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  // The include order index-shell.html uses: the ONE effort grade
  // (src/services/EffortGrade.mjs, read through its `window.EffortGrade`
  // bridge), then the extracted active-trip modules, then the view. Loading
  // the view alone left `effortGradeOf` undefined, so `atDeriveAdvisories`
  // threw into its own catch and EVERY hazard assertion in this file passed
  // vacuously — a zero-advisory trip whether or not it had RED conditions.
  const strip = (src) => src.split('\n')
    .filter((line) => !/^\s*import\b/.test(line))
    .join('\n')
    .replace(/^\s*export\s+/gm, '');
  for (const rel of ['/../services/EffortGrade.mjs', '/active-trip/state.mjs', '/active-trip/calculations.mjs', '/ActiveTripView.mjs']) {
    vm.runInContext(strip(fs.readFileSync(__dirname + rel, 'utf8')), sandbox);
  }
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
// User request: the hero's Gear / Journal tool chips were removed ("we have
// them already in the sidebar"). The cross-phase TOOLS still exist — the rail
// tabs below are their one door — but the hero no longer duplicates them.
assert(!source.includes('id="sc-gear"') && !source.includes('id="sc-journal"')
  && !source.includes('at-hero-tools'),
  'hero carries no duplicate Gear / Journal chips (the sidebar owns them)');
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
// ✨ Triggers is NOT part of the deployed briefing chrome any more (user
// request: moved to the Trip Designer's Trip Summary card). The pop's old
// anchor — a wrap inside .at-side-briefing-head — is retired with it, so the
// phase layout must not carry a third left-over copy of the control.
assert(source.indexOf('at-triggers-wrap') === -1 && source.indexOf('at-triggers-pop') === -1,
  'the deployed briefing chrome carries no Triggers control (it lives in the Trip Designer now)');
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

let ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'walk', startDate: '2026-08-20', intensity: 'low' });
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
ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'walk', startDate: '2026-08-20', intensity: 'low' });
ctx.window.globalDeployMission();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.tripState === 'active' && state.weatherConfirmed === true,
  'zero-hazard trips auto-satisfy the Brief step — Start Trip proceeds');
// The REAL bypass protection: RED/unacknowledged hazards block Start and
// open the hazard-review surface instead (never silently starts).
// One RED payload for both halves of the gate (the Start attempt and the
// review surface): `atHasRedHazards()` re-reads the DRAFT from storage, so a
// sandbox without a weather service reports zero advisories however severe the
// object handed to `atDeriveAdvisories` was.
const RED_WEATHER = {
  location: 'Alpine Basecamp',
  current: { temp: 39, wind: 65, rain: 0, uvi: 11 },
  days: [{
    dt: Math.floor(new Date(2026, 7, 20, 0, 0, 0).getTime() / 1000),
    tempMin: 26, tempMax: 39, wind: 65, rain: 0, uvi: 11, hourly: [],
  }],
};
ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'run', startDate: '2026-08-20', intensity: 'high' }, null, RED_WEATHER);
ctx.window.globalDeployMission();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.tripState === 'pre-deploy' && ctx.modal !== null,
  'Start Trip cannot bypass hazard acknowledgment (RED opens the review surface)');

ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'run', startDate: '2026-08-20', intensity: 'high', durationDays: 1 }, null, RED_WEATHER);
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

ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'walk', startDate: '2026-08-20', intensity: 'low' }, { weatherConfirmed: true, packedComplete: false, tripState: 'active' });
ctx.window.globalFinishMission = () => {};
assert(ctx.window.atResolveActiveStep() === 'ontrail', 'live state remains On Trail regardless of Gear readiness');
assert(JSON.parse(ctx.store.td_active_trip_confirm_state).packedComplete === false,
  'missing Gear readiness does not alter the phase state');

// Hero tools are plugin-gated (user report): the Journal chip must only
// render when the journal plugin is enabled, the Gear chip only with
// gearManager. Disabled plugins hide the chip — a tool that cannot open
// never teases the user. Mirrors the optional sidebar sections.
{
  const gctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'walk', startDate: '2026-08-20', intensity: 'low' });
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
  // The chips are gone, so there is nothing to hide — the hydrator must not
  // reach for them at all (the plugins gate the RAIL TABS now, which is where
  // a tool that cannot open is kept out of the user's way).
  assert(styles['sc-gear'] === undefined && styles['sc-journal'] === undefined
    && styles['at-hero-tools'] === undefined,
    'the hydrator no longer touches the removed chips with gearManager enabled');

  const gctx2 = makeSandbox({ origin: 'Alpine Basecamp', activity: 'walk', startDate: '2026-08-20', intensity: 'low' });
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
  assert(styles2['sc-gear'] === undefined && styles2['sc-journal'] === undefined
    && styles2['at-hero-tools'] === undefined && styles2['hf-tool-sep'] === undefined,
    'and it touches none of them when both plugins are disabled');
}

process.stdout.write('All focused three-phase Active Trip tests passed.\n');

// ── Pre-departure briefing: severity order + translated reasons ──────────
// User request 2026-11-28: "order by severity and also make sure we translate
// everything". The card led with a MED bright-moon advisory and buried a −28
// route gap at the bottom, and both reason lines printed in English inside a
// Spanish UI. Both behaviours are one function each, so they are tested here
// rather than through the whole hazard pipeline.
{
  const bctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'mod', durationDays: 1 });
  const sortBySeverity = bctx.sandbox._atSortBySeverity;
  assert(typeof sortBySeverity === 'function', 'the briefing sorts rows through one severity helper');
  const sorted = sortBySeverity([
    { id: 'moon', severity: 'med' },
    { id: 'pace', severity: 'high' },
    { id: 'weight', severity: 'med' },
    { id: 'untiered' },
    { id: 'rain', severity: 'high' }
  ]).map((row) => row.id);
  assert(sorted.join(',') === 'pace,rain,moon,weight,untiered',
    'HIGH rows lead, then MED, then untiered — stable inside a tier (got ' + sorted.join(',') + ')');

  const dedWhy = bctx.sandbox._atDedWhy;
  assert(typeof dedWhy === 'function', 'and every reason line goes through one translator');
  const essentialsPart = {
    why: '3 required items not in the gear closet (Warm Beanie) −12',
    whyParts: [{
      key: 'at.score.why.essentials',
      fallback: '3 required items not in the gear closet (Warm Beanie) −12',
      vars: { n: 3, names: 'Warm Beanie', p: 12 }
    }]
  };
  assert(dedWhy({ why: 'Night exposure (Ends 21:00) and no headlamp packed −10' })
    === 'Night exposure (Ends 21:00) and no headlamp packed −10',
    'a deduction that states no parts keeps its canonical English line');
  assert(dedWhy(essentialsPart) === '3 required items not in the gear closet (Warm Beanie) −12',
    'with no dictionary loaded the part prints its English fallback unchanged');

  bctx.window.i18nDict = {
    'at.score.why.essentials': {
      en: '{n} required items not in the gear closet ({names}) −{p}',
      es: '{n} piezas obligatorias fuera del armario de equipo ({names}) −{p}'
    },
    'at.score.why.route': {
      en: '{km} km over {days} day{d} = {rate} km/day{nights} −{p}',
      es: '{km} km en {days} día{d} = {rate} km/día{nights} −{p}'
    },
    'at.score.why.nightOvernight': {
      en: 'Overnight trip — hours of darkness −{p}',
      es: 'Ruta de varios días — horas de oscuridad −{p}'
    }
  };
  bctx.store.td_locale = 'es';
  assert(dedWhy(essentialsPart) === '3 piezas obligatorias fuera del armario de equipo (Warm Beanie) −12',
    'a Spanish reader gets the gear gap in Spanish, with its numbers intact');
  const routeLine = dedWhy({
    why: '6.8 km over 1 day = 6.8 km/day −28',
    whyParts: [{ key: 'at.score.why.route', fallback: '6.8 km over 1 day = 6.8 km/day −28', vars: { km: '6.8', days: 1, d: '', rate: '6.8', nights: '', p: 28 } }]
  });
  assert(routeLine === '6.8 km en 1 día = 6.8 km/día −28',
    'and the route gap in Spanish (got ' + routeLine + ')');
  const joined = dedWhy({
    why: 'Start at 22:00 — deep-night/pre-dawn visibility −8 · Overnight trip — hours of darkness −5',
    whyParts: [
      { key: 'at.score.why.nightDeepStart', fallback: 'Start at 22:00 — deep-night/pre-dawn visibility −8', vars: {} },
      { key: 'at.score.why.nightOvernight', fallback: 'Overnight trip — hours of darkness −5', vars: { p: 5 } }
    ]
  });
  assert(joined === 'Start at 22:00 — deep-night/pre-dawn visibility −8 · Ruta de varios días — horas de oscuridad −5',
    'every part is translated on its own and the parts keep their separator (got ' + joined + ')');
}

// ── Timeline copy: the sentence is ours, the food name is the catalogue's ──
// User report 2026-11-28: "Come Trail mix & jerky y descansa 10 min" — a
// translated sentence around an English meal name. The library carries both
// spellings, so the row asks it for the reader's one; a name it does not know
// stays exactly as the user wrote it.
{
  const llctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'mod', durationDays: 1 });
  const advice = llctx.sandbox.atTimelineAdviceLabel;
  assert(typeof advice === 'function', 'the timeline advice label is exposed for its readers');
  assert(advice({ kind: 'food', label: 'Trail mix & jerky', rest: true })
    === 'Recommended · Eat Trail mix & jerky and take a 10 min break',
    'an English reader gets the catalogue name unchanged');
  llctx.window.MealLibrary = {
    listLibrary: () => [
      { name: 'Trail mix & jerky', en: { name: 'Trail mix & jerky' }, es: { name: 'Frutos secos y cecina' } }
    ]
  };
  llctx.store.td_locale = 'es';
  llctx.window.i18nDict = {
    'at.timeline.adviceEatRest': {
      en: 'Recommended · Eat {name} and take a 10 min break',
      es: 'Recomendado · Come {name} y descansa 10 min'
    },
    'at.timeline.adviceEat': { en: 'Recommended · Eat {name}', es: 'Recomendado · Come {name}' }
  };
  assert(advice({ kind: 'food', label: 'Trail mix & jerky', rest: true })
    === 'Recomendado · Come Frutos secos y cecina y descansa 10 min',
    'a Spanish reader gets the Spanish meal name inside the Spanish sentence');
  assert(advice({ kind: 'food', label: 'Mi barrita casera' }) === 'Recomendado · Come Mi barrita casera',
    'and a meal the library does not know keeps the user\'s own words');
}
