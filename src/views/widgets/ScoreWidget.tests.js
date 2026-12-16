/**
 * ScoreWidget.tests.js — Trip Score overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount computes + populates score.
 *   4. Locale propagation.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/ScoreWidget.tests.js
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

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'ScoreWidget.mjs'), 'utf8');
// ScoreWidget's TEMPLATE calls window.BaseWidget.header/container at module
// evaluation time, so the real BaseWidget must be loaded into the sandbox
// first (mirrors the app's include order).
const baseWidgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'BaseWidget.mjs'), 'utf8');
// The widget grades the trip through the ONE shared resolver
// (js/services/EffortGrade.mjs); the stripEsm loader removes its import, so the
// sandbox gets the REAL service — not a test double — before the widget runs.
const effortGradeSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'EffortGrade.mjs'), 'utf8');

function loadWidget(sandbox) {
  vm.runInContext(stripEsm(effortGradeSrc), sandbox, { filename: 'EffortGrade.mjs' });
  vm.runInContext(stripEsm(mjsSrc), sandbox);
}

function buildMockSlot() {
  const slotListeners = {};
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _nodesByFp: {},
    _slotListeners: slotListeners,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._nodesByFp = {}; },
    addEventListener: function (type, fn) { (slotListeners[type] = slotListeners[type] || []).push(fn); },
    removeEventListener: function (type, fn) {
      if (!slotListeners[type]) return;
      slotListeners[type] = slotListeners[type].filter(function (f) { return f !== fn; });
    },
    _dispatchClick: function (ev) {
      ev = ev || { target: null };
      if (!slotListeners.click) return;
      slotListeners.click.slice().forEach(function (fn) { fn(ev); });
    },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        const tag = 'id="' + id + '"';
        const idx = this._innerHTML.indexOf(tag);
        if (idx === -1) return null;
        // Elements that start with a `hidden` attribute initialize hidden=true
        // (e.g. #ov-score-warn) — overlay logic reveals them via `.hidden`.
        const rest = this._innerHTML.slice(idx + tag.length);
        const initHidden = /^[^>]*\bhidden\b/.test(rest);
        return this._mkNode('#' + id, initHidden);
      }
      const classMatch = /^\.([\w-]+)$/.exec(selector);
      if (classMatch) {
        if (this._innerHTML.indexOf('class="' + classMatch[1]) === -1 && this._innerHTML.indexOf(classMatch[1] + ' ') === -1) return null;
        return this._mkNode('.' + classMatch[1]);
      }
      return null;
    },
    querySelectorAll(selector) {
      const single = this.querySelector(selector);
      return single ? [single] : [];
    },
    _mkNode(fp, initHidden) {
      const self = this;
      if (self._nodesByFp[fp]) return self._nodesByFp[fp];
      const attrs = {};
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _listeners: {},
        hidden: !!initHidden,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: { setProperty: function() {} },
        addEventListener: function(type, fn) { this._listeners[type] = fn; },
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
        setAttribute(k, v) { attrs[k] = String(v); },
      };
      self._nodesByFp[fp] = node;
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  // The widget now repaints on the SAME window events the Conditions score
  // card does, so the sandbox records listeners instead of ignoring them —
  // otherwise "wire" and "wire twice" are indistinguishable here.
  const winListeners = {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: locale + '-XX' },
    addEventListener(type, fn) {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners[type]) return;
      winListeners[type] = winListeners[type].filter(function (f) { return f !== fn; });
    },
    console: console,
    PluginKeyAvailability: opts.pluginKeyAvailability || undefined,
    __tdWeatherService: opts.__tdWeatherService,
    atAggregateWeather: opts.atAggregateWeather,
    atComputeTripScore: opts.atComputeTripScore,
    atTripRangeLabel: opts.atTripRangeLabel,
    tdGetState: opts.tdGetState,
    tdEnvSelectedLocLabel: opts.tdEnvSelectedLocLabel,
    tdIntensityFor: opts.tdIntensityFor,
    tdEnvScoreDraft: opts.tdEnvScoreDraft,
    tdDraftKey: opts.tdDraftKey,
    DemoDataDialog: opts.demoDataDialog,
    globalShowSharedModal: opts.globalShowSharedModal,
    globalOpenPreferencesModal: opts.globalOpenPreferencesModal,
    globalCloseTopmostModal: opts.globalCloseTopmostModal,
    globalOpenWidgetFullPanel: opts.globalOpenWidgetFullPanel || function() {},
    globalShowPanel: opts.globalShowPanel || function() {},
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return {
    sandbox: sb,
    winListeners: winListeners,
    dispatch: function (type) {
      const list = (winListeners[type] || []).slice();
      list.forEach(function (fn) { fn({ type: type }); });
    },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('ScoreWidget.mjs: static source check', (t) => {
    // One import, and it is the shared effort grade: the score is graded from
    // the activity (never the draft's written-through `intensity` mirror), so
    // this card cannot disagree with the Active Trip hero beside it.
    const imports = (mjsSrc.match(/^\s*import\s+[^;]+;/gm) || []);
    t.assert(imports.length === 1 && /from '\/js\/services\/EffortGrade\.mjs'/.test(imports[0]),
      'exactly one import: the shared effort grade (' + imports.join(' | ') + ')');
    t.assert(!/var intensity = draft\.intensity/.test(mjsSrc)
      && !/var _swInten = \(draft && \(draft\.intensity/.test(mjsSrc),
      'no reader rebuilds the grade from the raw intensity mirror');
    t.assert(/window\.mountScoreWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.__tdDesignerDraftKey \|\| window\.AT_DRAFT_KEY \|\| 'td_shell_designer_draft'/.test(mjsSrc),
      'draft key resolves through the canonical override (__tdDesignerDraftKey / AT_DRAFT_KEY)');
    t.assert(/window\.unmountScoreWidget\s*=/.test(mjsSrc), 'unmount attached');
    // User request: the numeric 88/100 chip (ov-scorecard-badge) is REMOVED
    // — the dial owns the score, the verdict/sub lines own the grade words.
    // The demo signal relocates to the canonical header .plugin-demo-badge
    // slot (#ov-score-demo, same as Alpine), hidden until mount reveals it.
    t.assert(!/ov-scorecard-badge/.test(mjsSrc),
      'the ov-scorecard-badge chip is gone from the widget (dial owns the score)');
    t.assert(/ov-score-demo/.test(mjsSrc) && /plugin-demo-badge/.test(mjsSrc),
      'the canonical header .plugin-demo-badge slot (#ov-score-demo) carries the demo signal');
    t.assert(/metaHtml:[\s\S]*?ov-score-demo/.test(mjsSrc),
      'the demo badge slot lives in the header metaHtml (not the body)');
  });

  await tester.group('mount renders score card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(slot._innerHTML.indexOf('class="widget"') !== -1, 'renders widget container');
    t.assert(slot._innerHTML.indexOf('Trip Score') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-score-dial') !== -1, 'renders score dial');
  });

  await tester.group('mount uses the canonical atComputeTripScore (same number as the hero ring)', (t) => {
    // User request: at-ov-score must match this widget. Both surfaces read
    // the single canonical algorithm (window.atComputeTripScore), so when
    // it is present the widget must use its score + deduction rows verbatim
    // instead of recomputing locally.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"high"}' },
      atComputeTripScore: function () {
        return {
          score: 77,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 18, pct: 100 },
            { icon: '🌧️', label: 'Rain impact', val: 5, pct: 25 },
          ],
        };
      },
      // A divergent legacy number seam must NOT win when the canonical exists.
      atComputeWeatherScore: function () { return 42; },
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', intensity: 'high' } });
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '77',
      'score comes from the canonical atComputeTripScore (got ' + slot._textByFingerprint['data-bind="ov-scorecard-num"'] + ')');
    t.assert(slot._textByFingerprint['data-bind="ov-score-ded-total"'] === '-23',
      'deduction total agrees with the canonical score (100-77=23)');
    const bd = slot._textByFingerprint['#ov-score-breakdown'] || '';
    t.assert(bd.indexOf('Wind impact') !== -1 && bd.indexOf('Rain impact') !== -1,
      'breakdown renders the canonical deduction rows');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-badge"'] !== 'DEMO',
      'live canonical score is not branded as demo data');
  });

  await tester.group('no payload is handed to the scorer (one call, like the full panel)', (t) => {
    // User report 2026-11: the card read 100 / "No deductions" while the full
    // panel opened from its \u26f6 read 92 / "Wind \u221213". The card preferred a
    // payload it had in reach (props.wx / the last forecast it saw); the panel
    // fetched for itself. One trip, two forecasts. The card now passes ONLY
    // the draft, so the canonical scorer fetches the same weather for both.
    const seen = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"high"}' },
      atComputeTripScore: function (draft, wx) {
        seen.push(wx);
        return { score: 92, hasLiveWeather: true, deductions: [{ icon: '\uD83D\uDCA8', label: 'Wind impact', val: 13, pct: 100 }] };
      },
      tdEnvScoreDraft: function (d) { return d; },
    });
    sb.sandbox.window.__tdLastWeatherData = { current: { temp: 14, wind: 36, rain: 0, uvi: 1 }, days: [] };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, {
      draft: { origin: 'Test City', intensity: 'high' },
      wx: { current: { temp: 14, wind: 0, rain: 0, uvi: 1 }, days: [] },
    });
    t.assert(seen.length > 0, 'the canonical scorer ran');
    t.assert(seen.every(function (wx) { return wx === undefined; }),
      'every call passes NO payload (props.wx and __tdLastWeatherData are ignored) — got '
        + JSON.stringify(seen));
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '92',
      'the card shows the canonical number (got '
        + slot._textByFingerprint['data-bind="ov-scorecard-num"'] + ')');
  });

  // User report 2026-10-18: this widget and the designer's Conditions score
  // card showed different numbers for ONE trip. The card resolved a live-state
  // draft (tdEnvScoreDraft), while this widget's fallback handed the canonical
  // scorer the RAW persisted draft — which carries route distance and the real
  // effort grade, so only this surface charged route pacing. The persisted
  // draft must go through the SAME resolver.
  await tester.group('persisted draft resolves through the shared score-draft resolver', (t) => {
    const STORED = {
      origin: 'Test City', startDate: '2026-08-10T06:00', durationDays: 3,
      activity: 'bike', intensity: 'high', distance: 60
    };
    const resolved = [];
    const received = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify(STORED) },
      tdEnvScoreDraft: function (source) {
        resolved.push(source || null);
        // The real resolver answers null for the no-argument (live state)
        // call on a cold page, and normalizes the draft it IS given.
        if (!source) return null;
        return {
          origin: source.origin, startDate: source.startDate, durationDays: source.durationDays,
          activity: source.activity, intensity: source.intensity,
          distance: source.distance, forecastSource: 'live'
        };
      },
      atComputeTripScore: function (draft) {
        received.push(draft);
        return { score: 64, hasLiveWeather: true, deductions: [] };
      },
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(resolved.length === 2 && resolved[0] === null && resolved[1] && resolved[1].distance === 60,
      'the live-state call comes first, then the persisted draft is offered to the resolver');
    t.assert(received.length === 1 && received[0] && received[0].distance === 60
      && received[0].activity === 'bike' && received[0].durationDays === 3,
      'the canonical scorer receives the RESOLVED draft (route distance + real effort), not the raw stored blob');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '64',
      'and the dial shows the canonical score');
  });

  // User report (2026-09): the widget dial read 82 while its own breakdown
  // rows summed to 20 and the footer claimed −18 — the canonical had
  // blended a 15% campsite-quality component into the ring (80→82) that
  // had no deduction row, so "Base − Deductions" silently disagreed with
  // the dial AND its own row list. Fix: the footer must equal the row sum,
  // and the breakdown must explain the blend with a Campsite-quality row.
  await tester.group('pitch blend row reconciles the ring with the row list', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}' },
      atComputeTripScore: function () {
        return {
          score: 82,
          hasLiveWeather: true,
          pitchBlend: { weather: 80, pitch: 92, weight: 0.15 },
          deductions: [
            { icon: '🌡', label: 'Temp impact', val: 10, pct: 100 },
            { icon: '💧', label: 'Hydration demand', val: 5, pct: 25 },
            { icon: '🕷️', label: 'Tick season', val: 5, pct: 25 },
          ],
        };
      },
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '82',
      'dial shows the blended canonical score (82)');
    t.assert(slot._textByFingerprint['data-bind="ov-score-ded-total"'] === '-20',
      'footer total equals the ROW SUM (−20), not 100 − score (−18)');
    const bd = slot._textByFingerprint['#ov-score-breakdown'] || '';
    t.assert(bd.indexOf('Campsite blend (15%)') !== -1, 'breakdown shows the campsite blend row');
    t.assert(bd.indexOf('92/100') !== -1 && bd.indexOf('Weather safety 80/100') !== -1,
      'blend row explains the 80 → 92 → 82 reconciliation');
  });

  // Localization (user request 2026-09): canonical deduction labels render
  // through i18n keys in the active locale (the canonical keeps English
  // labels because internal grouping matches on them).
  await tester.group('Spanish: deduction row labels localize', (t) => {
    const esDict = {
      'widget.score.ded.temp': 'Impacto de temperatura',
      'widget.score.ded.hydration': 'Demanda de hidratación',
      'widget.score.ded.tick': 'Temporada de garrapatas'
    };
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}' },
      atComputeTripScore: function () {
        return {
          score: 77,
          hasLiveWeather: true,
          deductions: [
            { icon: '🌡', label: 'Temp impact', val: 16, pct: 100 },
            { icon: '💧', label: 'Hydration demand', val: 8, pct: 40 },
            { icon: '🕷️', label: 'Tick season', val: 5, pct: 25 },
          ],
        };
      },
    });
    sb.sandbox.window.globalT = function (key) { return esDict[key] || null; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', intensity: 'mod' } });
    const bd = slot._textByFingerprint['#ov-score-breakdown'] || '';
    t.assert(bd.indexOf('Impacto de temperatura') !== -1 && bd.indexOf('Demanda de hidratación') !== -1 && bd.indexOf('Temporada de garrapatas') !== -1,
      'breakdown rows localize (got: ' + bd.slice(0, 120) + ')');
    t.assert(bd.indexOf('Temp impact') === -1, 'English labels are not leaked');
  });

  // User report: the Score widget showed 82 while the designer's conditions
  // Trip Score card showed 73 for the same trip. Root cause: the designer's
  // draft auto-save is a no-op, so the persisted draft is stale vs the live
  // trip being edited. The widget must prefer the LIVE designer state
  // (window.tdGetState, completeness-gated like BriefingPanel._deriveState)
  // and normalize it exactly like the env score card so both surfaces agree.
  await tester.group('mount prefers the live designer trip over the stale persisted draft', (t) => {
    const received = [];
    const sb = buildSandbox({
      storage: {
        // Stale saved trip: cooler 33° window (would score ~82).
        'td_shell_designer_draft': JSON.stringify({ origin: 'Old City', startDate: '2026-09-05T16:17', durationDays: 0.1, activity: 'hike', intensity: 'mod' }),
      },
      // Live trip the user is editing: hot 35° window (scores 73).
      tdGetState: function () {
        return { origin: 'My Location', startDate: '2026-09-05T13:54', durationDays: 1, activity: 'hike', intensity: 'mod' };
      },
      tdEnvSelectedLocLabel: function (state) { return state.origin; },
      tdIntensityFor: function (state) { return state.intensity || 'mod'; },
      atComputeTripScore: function (draft) {
        received.push(draft);
        return {
          score: 73,
          hasLiveWeather: true,
          deductions: [
            { icon: '🌡', label: 'Temp impact', val: 16, pct: 100 },
            { icon: '💧', label: 'Hydration demand', val: 8, pct: 40 },
            { icon: '🕷️', label: 'Tick season', val: 5, pct: 25 },
          ],
        };
      },
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(received.length === 1, 'canonical score called with the live draft');
    t.assert(received[0] && received[0].origin === 'My Location' && received[0].startDate === '2026-09-05T13:54',
      'live trip (not the stale persisted draft) drives the score');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '73',
      'widget shows the same score as the conditions card (73)');
    const bd = slot._textByFingerprint['#ov-score-breakdown'] || '';
    t.assert(bd.indexOf('Temp impact') !== -1 && bd.indexOf('Hydration demand') !== -1 && bd.indexOf('Tick season') !== -1,
      'breakdown rows mirror the conditions card deductions');
  });

  // Incomplete live scratch state (e.g. origin picked, startDate cleared by
  // Reset) must NEVER shadow the saved trip — the BriefingPanel completeness
  // gate, applied to the widget so it cannot show a fabricated score.
  await tester.group('incomplete live designer state falls back to the persisted draft', (t) => {
    const received = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Persisted City', startDate: '2026-09-01T08:00', durationDays: 2, intensity: 'low' }) },
      tdGetState: function () { return { origin: 'Scratch City' }; }, // no startDate
      atComputeTripScore: function (draft) { received.push(draft); return { score: 90, hasLiveWeather: true, deductions: [] }; },
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(received.length === 1 && received[0] && received[0].origin === 'Persisted City' && received[0].intensity === 'low',
      'incomplete live state falls through to the persisted draft');
  });

  await tester.group('mount computes score from draft', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","forecastSource":"mock"}' } });
    // No live weather service in the sandbox: the score comes from the
    // route/forecast model fallback (atComputeWeatherScore), mirroring
    // how ScoreFullWidget computes it without live weather.
    sb.sandbox.window.atComputeWeatherScore = function () { return 90; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '90',
      'score computed from model fallback');
  });

  await tester.group('breakdown rows keep label/value separated (regression)', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}' } });
    // Tier 2 fallback path: no live weather service in the sandbox, so the
    // score comes from the route/forecast model, which renders the
    // "Model adjustment" breakdown row. Regression for the run-on
    // "Model adjustment-5" text (label and value spans glued together).
    sb.sandbox.window.atComputeWeatherScore = function () { return 95; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    const bd = slot._textByFingerprint['#ov-score-breakdown'] || '';
    t.assert(bd.indexOf('Model adjustment') !== -1, 'renders Model adjustment row');
    t.assert(bd.indexOf('Model adjustment</span> <span class="sv">') !== -1, 'label and value are separated by a space');
    t.assert(bd.indexOf('</span><span class="sv">-') === -1, 'no run-on label/value pairs');
  });

  await tester.group('fallback weather math matches the canonical thresholds (bug 2026-08: rain ≥ 20 → 30)', (t) => {
    // Without window.atComputeTripScore the widget recomputes from live
    // weather locally. Audit fix: the fallback deducted rain at 20% while
    // the canonical WX_THRESH.RAIN is 30 — a 25% day would score −5 here
    // and −0 on the hero ring. The fallback must agree with the canonical.
    const mk = (rain, wind) => {
      const sb = buildSandbox({
        __tdWeatherService: {
          getWeatherData: function () {
            return { current: { temp: 15, wind: wind || 8, rain: rain, feel: 15, uvi: 1 } };
          }
        }
      });
      vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
      loadWidget(sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', intensity: 'mod' } });
      return slot._textByFingerprint['#ov-score-breakdown'] || '';
    };
    let bd = mk(25);
    t.assert(bd.indexOf('Rain impact') === -1,
      'rain 25% (below canonical 30% threshold) → no rain deduction — got: ' + bd);
    bd = mk(30);
    t.assert(bd.indexOf('Rain impact') !== -1 && bd.indexOf('-6') !== -1,
      'rain 30% (at canonical threshold) → rain −6 — got: ' + bd);
    bd = mk(18, 30);
    t.assert(bd.indexOf('Wind impact') !== -1 && bd.indexOf('-6') !== -1,
      'wind 30 km/h → wind −6 (canonical (30−25)×1.2) — got: ' + bd);
    bd = mk(10, 10);
    t.assert(bd.indexOf('Rain impact') === -1 && bd.indexOf('Wind impact') === -1,
      'benign day → no weather rows at all — got: ' + bd);
  });

  await tester.group('demo/API-key strategy: Demo data badge tap opens the shared demo dialog', (t) => {
    const modalCalls = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      pluginKeyAvailability: { computeStatus: function () { return { available: false }; } },
      demoDataDialog: {
        open: function (opts) { modalCalls.push(opts); },
        openApiKeyConfig: function () {}
      }
    });
    sb.sandbox.window.atComputeWeatherScore = function () { return 90; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    const demoNode = slot._nodesByFp['#ov-score-demo'];
    t.assert(demoNode && demoNode.hidden === false,
      'header demo badge is revealed when the weather key is missing');
    t.assert((slot._textByFingerprint['#ov-score-demo'] || '').indexOf("DEMO") !== -1,
      'demo badge reads DEMO (canonical .plugin-demo-badge label)');
    t.assert(demoNode && typeof demoNode._listeners.click === 'function',
      'demo badge is clickable');
    t.assert(demoNode && typeof demoNode._listeners.keydown === 'function',
      'demo badge is keyboard-operable (Enter/Space)');
    t.assert(modalCalls.length === 0, 'dialog does NOT auto-open on mount');
    demoNode._listeners.click({ stopPropagation: function () {} });
    t.assert(modalCalls.length === 1, 'tapping the badge opens the friendly dialog');
    t.assert(modalCalls.length && modalCalls[0].providerKey === 'openweather',
      'dialog deep-links to the OpenWeather key config');
    t.assert(modalCalls.length && modalCalls[0].titleKey === 'widget.score.demo.dialog.title',
      'dialog reuses the score-specific copy keys');
    t.assert(modalCalls.length && modalCalls[0].icon === '🎯',
      'dialog keeps the score icon');
    // User request: no "add an API key" verdict copy — the demo badge is
    // the honest signal; the advice line shows the real grade copy.
    t.assert((slot._textByFingerprint['data-bind="ov-scorecard-advice"'] || '').indexOf('API key') === -1,
      'advice no longer steers to an API key (demo badge is the signal)');
    // Full-panel parity (user request): the widget shows the SAME verdict
    // + sub text as the full version — “Well dialed / Strong readiness.
    // No major concerns.” — even in demo mode.
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-advice"'] === 'Well dialed',
      'advice mirrors the full panel verdict (Well dialed) even in demo mode');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-sub"'] === 'Strong readiness. No major concerns.',
      'sub line mirrors the full panel copy (Strong readiness. No major concerns.)');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '90',
      'demo score still shown behind the honest badge');
  });

  // A missing/stale forecast is a DATA gap, not demo data (user report: a
  // stale trip window was badged DEMO while the card's own copy said
  // "No forecast in this trip window"). The badge belongs to the demo provider only.
  await tester.group('no live data is not demo data — the badge stays hidden', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' } });
    sb.sandbox.window.atComputeWeatherScore = function () { return 90; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    const demoNode = slot._nodesByFp['#ov-score-demo'];
    t.assert(demoNode && demoNode.hidden === true,
      'the demo badge stays hidden without a demo signal — no data is not demo data');
    t.assert((slot._textByFingerprint['#ov-score-demo'] || '').indexOf("DEMO") === -1,
      'and no DEMO label is painted');
    t.assert((slot._textByFingerprint['data-bind="ov-scorecard-advice"'] || '').indexOf('preview') === -1,
      'advice no longer calls the score a preview (grade copy only)');
  });

  // The card's chrome must match the shell (user direction 2026-12: stroke
  // icons, not emoji), and an unscored card must not print arithmetic for a
  // number it does not have — the footer used to read "Base score 100 /
  // Deductions --" under a "--" dial, which looks like a 100 that was graded.
  await tester.group('card chrome: stroke shield, and no base score without a score', (t) => {
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    const html = String(slot._innerHTML);
    t.assert(/<span class="w-emoji"[^>]*><svg class="ul-ico-svg"/.test(html),
      'the header draws a stroke SVG where the emoji used to sit');
    t.assert(html.indexOf(String.fromCodePoint(0x1F6E1)) === -1,
      'and no shield emoji is left anywhere in the card');
    t.assert(html.indexOf('font-size:22px') === -1 && html.indexOf('--sc-pct:0') === -1,
      'presentation lives in CSS — no inline icon size or dial variables in the template');
    const base = slot._nodesByFp['#ov-score-base'];
    t.assert(base && base.hidden === true,
      'with no score the base-score footer is hidden (no 100 / -- arithmetic under a "--" dial)');
  });

  // The reported contradiction: with no API key the forecast is DEMO, and the
  // three Trip Score surfaces disagreed — this compact card painted
  // 100 / "Well dialed" / "No deductions" (and hid its own demo badge), while
  // the full Score widget and the designer's Conditions card both said
  // "No forecast available". Cause: the scoring fallback treated
  // `wData.current` existing as proof the weather was LIVE. The demo provider
  // answers with a full `current` block, so a keyless session scored as perfect
  // — and setting hasRealWeather from it also suppressed the badge that would
  // have explained the number.
  await tester.group('demo forecast is not scored as real weather (surface parity)', (t) => {
    const mkDemoSandbox = () => buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      // A calm mock day: zero deductions, so an unguarded fallback yields 100.
      __tdWeatherService: {
        getWeatherData: function () {
          return { current: { temp: 15, wind: 5, rain: 0, feel: 15, uvi: 1 } };
        }
      },
      pluginKeyAvailability: { computeStatus: function () { return { available: false }; } }
    });

    // 1. Keyless session: no fabricated score, and the badge is REVEALED so the
    //    reason is visible rather than silently hidden.
    const demo = mkDemoSandbox();
    vm.runInContext(stripEsm(baseWidgetSrc), demo.sandbox);
    loadWidget(demo.sandbox);
    const slot = buildMockSlot();
    demo.sandbox.window.mountScoreWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '--',
      'a DEMO payload never produces a number (got '
        + slot._textByFingerprint['data-bind="ov-scorecard-num"'] + ')');
    t.assert((slot._textByFingerprint['data-bind="ov-scorecard-advice"'] || '').indexOf("No forecast") !== -1,
      'the card states the no-forecast state, matching the full widget + designer card (got '
        + slot._textByFingerprint['data-bind="ov-scorecard-advice"'] + ')');
    t.assert((slot._textByFingerprint['data-bind="ov-scorecard-advice"'] || '').indexOf("Well dialed") === -1,
      'a DEMO payload never renders the "Well dialed" verdict');
    const badge = slot._nodesByFp['#ov-score-demo'];
    t.assert(badge && badge.hidden === false,
      'the demo badge is REVEALED — scoring demo data must not hide the only signal that explains it');
    t.assert((slot._textByFingerprint['#ov-score-demo'] || '').indexOf("DEMO") !== -1,
      'the revealed badge reads DEMO');
    t.assert(slot._textByFingerprint['data-bind="ov-score-ded-total'] === '--'
      || slot._textByFingerprint['data-bind="ov-score-ded-total"'] === '--',
      'no deduction total is invented from demo data');

    // 2. A REAL forecast through the same fallback still scores — the fix gates
    //    on the demo seam, it does not disable the fallback.
    const live = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      __tdWeatherService: {
        getWeatherData: function () {
          return { current: { temp: 15, wind: 5, rain: 0, feel: 15, uvi: 1 } };
        }
      },
      pluginKeyAvailability: { computeStatus: function () { return { available: true }; } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), live.sandbox);
    loadWidget(live.sandbox);
    const slot2 = buildMockSlot();
    live.sandbox.window.mountScoreWidget(slot2);
    t.assert(slot2._textByFingerprint['data-bind="ov-scorecard-num"'] === '100',
      'a LIVE payload through the fallback still scores (got '
        + slot2._textByFingerprint['data-bind="ov-scorecard-num"'] + ')');
    const badge2 = slot2._nodesByFp['#ov-score-demo'];
    t.assert(badge2 && badge2.hidden === true,
      'no demo badge when the weather is live');

    // 3. Fail OPEN when the demo seam is absent (older bundle / sandbox): the
    //    fallback is exactly what those environments rely on.
    const noSeam = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      __tdWeatherService: {
        getWeatherData: function () {
          return { current: { temp: 15, wind: 5, rain: 0, feel: 15, uvi: 1 } };
        }
      }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), noSeam.sandbox);
    loadWidget(noSeam.sandbox);
    const slot3 = buildMockSlot();
    noSeam.sandbox.window.mountScoreWidget(slot3);
    t.assert(slot3._textByFingerprint['data-bind="ov-scorecard-num"'] === '100',
      'with no demo seam loaded the fallback scores as before (fail-open, got '
        + slot3._textByFingerprint['data-bind="ov-scorecard-num"'] + ')');
  });

  // The canonical scorer is authoritative about "no forecast": an explicit
  // `score: null` means the trip is UNSCORED, and the legacy fallback — which a
  // calm mock payload turns into 100 / "Well dialed" / "No deductions" — must
  // not run over it. That fallback exists for bundles WITHOUT the canonical
  // (user report: 100 on this card while every other surface said the trip had
  // no forecast).
  await tester.group('a canonical "no forecast" is final — the fallback never invents a score', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      atComputeTripScore: function () {
        return { score: null, hasLiveWeather: false, deductions: [], noWindowForecast: false };
      },
      __tdWeatherService: {
        getWeatherData: function () {
          return { current: { temp: 15, wind: 5, rain: 0, feel: 15, uvi: 1 } };
        }
      },
      pluginKeyAvailability: { computeStatus: function () { return { available: true }; } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', startDate: '2026-08-23T10:00' } });
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '--',
      'a canonical null score stays unscored — no fallback number (got '
        + slot._textByFingerprint['data-bind="ov-scorecard-num"'] + ')');
    t.assert((slot._textByFingerprint['data-bind="ov-scorecard-advice"'] || '').indexOf('Well dialed') === -1,
      'and the card never says "Well dialed" for a trip with no forecast (got '
        + slot._textByFingerprint['data-bind="ov-scorecard-advice"'] + ')');
    t.assert(slot._textByFingerprint['data-bind="ov-score-ded-total"'] === '--',
      'no deduction total is invented either');
  });

  await tester.group('trip-window badge: shows the start→end range, hidden without a start date', (t) => {
    // User request: the widget carries the trip range as a badge — same
    // range the score covers (start → start + duration).
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}' },
      atComputeTripScore: function() { return { score: 85, hasLiveWeather: true, deductions: [] }; },
      atTripRangeLabel: function() { return 'Aug 23 – Aug 25'; }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', startDate: '2026-08-23T10:00', durationDays: 3 } });
    const chip = slot.querySelector('#ov-score-range');
    t.assert(chip && chip.hidden === false, 'range badge revealed when the draft has a start date');
    t.assert(slot._textByFingerprint['#ov-score-range'] === '\uD83D\uDDD3\uFE0F Aug 23 – Aug 25',
      'range badge carries the trip window label (got ' + slot._textByFingerprint['#ov-score-range'] + ')');
    // No start date → no range → badge stays hidden.
    const sb2 = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}' },
      atComputeTripScore: function() { return { score: 85, hasLiveWeather: true, deductions: [] }; }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb2.sandbox);
    loadWidget(sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountScoreWidget(slot2, { draft: { origin: 'Test City', durationDays: 3 } });
    const chip2 = slot2.querySelector('#ov-score-range');
    t.assert(chip2 && chip2.hidden === true, 'range badge hidden when the draft has no start date');
  });
  await tester.group('score breakdown toggle hidden in the normal widget (full view owns it)', (t) => {
    // User request: hide the "Score breakdown" collapsible head from the
    // normal widget only. The toggle lives in the full view; the normal
    // widget keeps the breakdown section hidden.
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"high"}' } });
    sb.sandbox.window.atComputeTripScore = function () {
      return {
        score: 77,
        hasLiveWeather: true,
        deductions: [
          { icon: '💨', label: 'Wind impact', val: 18, pct: 100 },
          { icon: '🌧️', label: 'Rain impact', val: 5, pct: 25 },
        ],
      };
    };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    const head = slot.querySelector('#ov-score-breakdown-head');
    t.assert(!head, 'breakdown section head is not rendered in the normal widget');
    t.assert(slot._innerHTML.indexOf('ov-score-breakdown-head') === -1, 'breakdown head markup absent from the normal widget template');
    t.assert(slot._innerHTML.indexOf('sc-bd-toggle') === -1, 'old round header switch (📋) removed from the template');
    const sec = slot.querySelector('#ov-score-breakdown');
    t.assert(!!sec && sec.hidden === true, 'breakdown section hidden in the normal widget by default');
    // Even a persisted "expanded" state must not expose the breakdown in the
    // normal widget (no toggle to control it).
    const sb2 = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Test City","intensity":"high"}',
        td_sc_breakdown_visible: '1'
      }
    });
    sb2.sandbox.window.atComputeTripScore = function () {
      return { score: 77, hasLiveWeather: true, deductions: [{ icon: '💨', label: 'Wind impact', val: 18, pct: 100 }] };
    };
    vm.runInContext(stripEsm(baseWidgetSrc), sb2.sandbox);
    loadWidget(sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountScoreWidget(slot2);
    t.assert(!slot2.querySelector('#ov-score-breakdown-head'), 'head absent on remount in the normal widget');
    const sec2 = slot2.querySelector('#ov-score-breakdown');
    t.assert(!!sec2 && sec2.hidden === true, 'breakdown stays hidden in the normal widget even when persisted expanded');
  });

  await tester.group('demo/API-key strategy: live weather keeps the numeric score chip', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' } });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; }
    };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    const demoNode = slot._nodesByFp['#ov-score-demo'];
    t.assert(demoNode && demoNode.hidden === true,
      'live weather keeps the header demo badge hidden (no demo signal)');
    t.assert(!/ov-scorecard-badge/.test(slot._innerHTML),
      'the numeric score chip is absent from the rendered card');
  });

  await tester.group('card tap opens the full version in the right inspector', (t) => {
    // User request (TODO): tapping the Score card must open the FULL Score
    // version in the modal right panel — globalOpenWidgetFullPanel('Score')
    // (ScoreFull registry variant), NOT the old dead .at-card query.
    const calls = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      atComputeTripScore: function () { return { score: 77, deductions: [] }; },
      globalOpenWidgetFullPanel: function (name) { calls.push(name); }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    // Card-background tap → full panel.
    slot._dispatchClick({ target: { closest: function () { return null; } }, stopPropagation: function () {} });
    t.assert(calls.length === 1 && calls[0] === 'Score',
      'card tap opens the full panel via globalOpenWidgetFullPanel("Score")');
    // Interactive control tap → ignored (⋯ trigger / buttons own their tap).
    slot._dispatchClick({ target: { closest: function () { return { tagName: 'BUTTON' }; } }, stopPropagation: function () {} });
    t.assert(calls.length === 1,
      'interactive control tap does NOT open the full panel');
    // Unmount removes the handler.
    sb.sandbox.window.unmountScoreWidget(slot);
    slot._dispatchClick({ target: { closest: function () { return null; } }, stopPropagation: function () {} });
    t.assert(calls.length === 1,
      'unmount removes the tap handler');
  });

  await tester.group('gear gate: Pack weight row + penalty dropped when the Gear Pack is disabled', (t) => {
    // User request (2026-08): with the Gear Pack plugin off the Trip Score
    // widget must not render a Pack weight row nor count the gear penalty.
    // The canonical algorithm already excludes it; this guards older
    // bundles that still return a Pack weight row.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}',
        plugin_gearManager: 'false'
      },
      atComputeTripScore: function () {
        return {
          score: 75,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 12, pct: 60 },
            { icon: '⚖️', label: 'Pack weight', val: 13, pct: 65 },
          ],
        };
      },
      atComputeWeatherScore: function () { return 75; } // must NOT win over the canonical
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', intensity: 'mod' } });
    const bd = slot._textByFingerprint['#ov-score-breakdown'] || '';
    t.assert(bd.indexOf('Pack weight') === -1, 'no Pack weight row in the breakdown with Gear Pack disabled');
    t.assert(bd.indexOf('Wind impact') !== -1, 'weather rows still render');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '88',
      'score drops the hidden gear penalty (75 + 13)');
    t.assert(slot._textByFingerprint['data-bind="ov-score-ded-total"'] === '-12',
      'footer total excludes the hidden gear penalty (got ' + slot._textByFingerprint['data-bind="ov-score-ded-total"'] + ')');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '88',
      'the dial owns the numeric score (88) — no separate 88/100 chip exists');
    t.assert(!/ov-scorecard-badge/.test(slot._innerHTML),
      'the numeric score chip is absent from the rendered card');
  });

  await tester.group('gear gate: Pack weight row kept when the Gear Pack is enabled', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}' }, // no plugin flag → enabled
      atComputeTripScore: function () {
        return {
          score: 75,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 12, pct: 60 },
            { icon: '⚖️', label: 'Pack weight', val: 13, pct: 65 },
          ],
        };
      }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', intensity: 'mod' } });
    const bd = slot._textByFingerprint['#ov-score-breakdown'] || '';
    t.assert(bd.indexOf('Pack weight') !== -1, 'Pack weight row still rendered when gearManager is on');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '75',
      'score unchanged (gear penalty kept)');
    t.assert(slot._textByFingerprint['data-bind="ov-score-ded-total"'] === '-25',
      'footer total counts the gear penalty (12 + 13)');
  });

  // User report 2026-10-18 ("slot-score-at and td-env-score-toggle are again
  // showing different scores"): the Conditions card repaints whenever the trip
  // weather envelope / forecast / deployed draft changes, because the designer
  // render pipeline owns it. This widget painted ONCE at mount, so it kept the
  // number it computed before that data landed. Both surfaces must now answer
  // the same events.
  await tester.group('live sync: the dial recomputes when the trip data lands after mount', (t) => {
    let envelopeLanded = false;
    let calls = 0;
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","startDate":"2026-08-10T06:00","durationDays":2}' },
      atComputeTripScore: function () {
        calls++;
        return { score: envelopeLanded ? 72 : 90, hasLiveWeather: true, deductions: [] };
      },
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '90',
      'first paint scores the data available at mount');
    t.assert((sb.winListeners['td:trip-envelope-updated'] || []).length === 1,
      'mount subscribes to the trip-envelope announcement');
    t.assert((sb.winListeners['at:draft_saved'] || []).length === 1,
      'mount subscribes to the deployed-draft announcement');

    envelopeLanded = true;
    sb.dispatch('td:trip-envelope-updated');
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '72',
      'the dial follows the envelope repaint (was frozen on the mount-time number)');
    t.assert(calls === 2,
      'the repaint RE-RAN the canonical scorer instead of reformatting the old number');
    t.assert((sb.winListeners['td:trip-envelope-updated'] || []).length === 1,
      'the repaint re-wires WITHOUT stacking a second subscription');

    // THE PACK IS AN INPUT (user report 2026-12-06: "showing again a different
    // value than" — this card read 59 while the full panel read 49, and the
    // card's own breakdown had no Pack weight row at all, because it computed
    // its number while the pack was still empty and nothing told it the pack
    // had changed). Both gear announcements must repaint it.
    t.assert((sb.winListeners['td:gear-closet-changed'] || []).length === 1,
      'mount subscribes to the gear checklist / closet announcement');
    t.assert((sb.winListeners['td:gear-used-changed'] || []).length === 1,
      'and to the used-state announcement (both move the packed weight)');
    envelopeLanded = false;
    const beforePack = calls;
    sb.dispatch('td:gear-closet-changed');
    t.assert(calls === beforePack + 1, 'ticking gear re-runs the canonical scorer');

    const before = calls;
    sb.sandbox.window.unmountScoreWidget(slot);
    t.assert((sb.winListeners['td:trip-envelope-updated'] || []).length === 0,
      'unmount detaches the live sync');
    t.assert((sb.winListeners['td:gear-closet-changed'] || []).length === 0,
      'including the gear announcement');
    sb.dispatch('td:trip-envelope-updated');
    t.assert(calls === before, 'a detached widget does not recompute');
  });

  // User request: on trail the number must be dateable, and it must also say
  // WHERE the trip's worst conditions sit — "82 overall" is useless if a
  // 90-minute squall is on the route at 16:00.
  await tester.group('live trip: refreshed-at marker + the whole-trip worst hour', (t) => {
    const liveScore = function () {
      return {
        score: 82, hasLiveWeather: true, deductions: [],
        worst: { atMs: Date.parse('2026-10-30T16:00:00'), kind: 'rain', label: '🌧️ 80%' },
      };
    };
    const mk = function (state, scoreFn) {
      const sb = buildSandbox({
        storage: { 'td_shell_designer_draft': '{"origin":"Test City","intensity":"mod"}' },
        atComputeTripScore: scoreFn || liveScore,
      });
      sb.sandbox.window.atDeriveTripState = function () { return state; };
      vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
      loadWidget(sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountScoreWidget(slot);
      return { sb: sb, slot: slot };
    };

    const live = mk('active');
    const liveChip = live.slot.querySelector('#ov-score-live');
    t.assert(liveChip && liveChip.hidden === false,
      'an on-trail trip shows the refreshed-at marker');
    t.assert(/Live · \d\d:\d\d/.test(live.slot._textByFingerprint['#ov-score-live'] || ''),
      '…carrying the clock time it refreshed (got ' + live.slot._textByFingerprint['#ov-score-live'] + ')');
    const worstEl = live.slot.querySelector('#ov-score-worst');
    t.assert(worstEl && worstEl.hidden === false,
      'the whole-trip worst hour is stated beside the number');
    t.assert(/Worst on route: 🌧️ 80% · 16:00/.test(live.slot._textByFingerprint['#ov-score-worst'] || ''),
      '…with its own condition and time (got ' + live.slot._textByFingerprint['#ov-score-worst'] + ')');
    t.assert(!!live.slot.__scoreRefreshTimer,
      'an on-trail refresh timer is scheduled (the card no longer freezes at mount)');
    live.sb.sandbox.window.unmountScoreWidget(live.slot);
    t.assert(live.slot.__scoreRefreshTimer === null,
      'unmount clears the refresh timer (no repaint scheduled into an empty slot)');

    // Pre-departure: nothing is happening yet, so the score is not "live".
    const pre = mk('pre-deploy');
    const preChip = pre.slot.querySelector('#ov-score-live');
    t.assert(preChip && preChip.hidden === true,
      'a pre-departure score is not dressed as a live reading');

    // A benign forecast has no worst hour → no line, no invented "worst".
    const benign = mk('active', function () { return { score: 90, hasLiveWeather: true, deductions: [] }; });
    const benignEl = benign.slot.querySelector('#ov-score-worst');
    t.assert(benignEl && benignEl.hidden === true && (benign.slot._textByFingerprint['#ov-score-worst'] || '') === '',
      'no worst hour → the line stays hidden and empty');
    t.assert(/var _SCORE_REFRESH_MS = 5 \* 60 \* 1000;/.test(mjsSrc)
      && /if \(!_tripIsLive\(\)\) return;/.test(mjsSrc),
      'the refresh tick is gated on the trip actually being on trail');
  });

  await tester.group('stored score on a passed window shows the score with a Stale chip', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test City","startDate":"2020-01-01T08:00:00","durationDays":1}' },
      atComputeTripScore: function () {
        return { score: 81, hasLiveWeather: false, stale: true, deductions: [] };
      },
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot, { draft: { origin: 'Test City', startDate: '2020-01-01T08:00:00', durationDays: 1 } });
    t.assert(slot._textByFingerprint['data-bind="ov-scorecard-num"'] === '81',
      'stored score is shown instead of an empty state');
    const chip = slot.querySelector('#ov-score-stale');
    t.assert(chip && chip.hidden === false, 'stale chip is visible');
    t.assert(slot._textByFingerprint['#ov-score-stale'] === 'Stale',
      'stale chip reads Stale');
    t.assert(/trip window has passed/i.test(slot._textByFingerprint['data-bind="ov-scorecard-sub"'] || ''),
      'sub explains the trip window has passed');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountScoreWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
