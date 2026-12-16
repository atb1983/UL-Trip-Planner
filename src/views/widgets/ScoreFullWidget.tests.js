/**
 * ScoreFullWidget.tests.js — Trip Score inspector panel tests.
 *
 * Run:    node src/views/widgets/ScoreFullWidget.tests.js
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
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'ScoreFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _nodesByFp: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._nodesByFp = {}; },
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
        // (e.g. the Campsite subrow) — plugin gates hide/unhide via `.hidden`.
        const rest = this._innerHTML.slice(idx + tag.length);
        const initHidden = /^[^>]*\bhidden\b/.test(rest);
        return this._mkNode('#' + id, initHidden);
      }
      return null;
    },
    _mkNode(fp, initHidden) {
      const self = this;
      if (self._nodesByFp[fp]) return self._nodesByFp[fp];
      const node = {
        _text: self._textByFingerprint[fp] || '',
        hidden: !!initHidden,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) {
          self._textByFingerprint[fp] = String(v).replace(/<[^>]+>/g, '');
        },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        // Records demo-banner insertions so tests can assert the CTA
        // (mirrors InsightsFullWidget.tests.js buildDemoSlot).
        insertAdjacentHTML: function(position, html) {
          self._textByFingerprint[fp + '|banner'] = (self._textByFingerprint[fp + '|banner'] || '') + html;
        },
        parentNode: {},
      };
      self._nodesByFp[fp] = node;
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const store = opts.localStorage ? Object.assign({}, opts.localStorage) : {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    atComputeWeatherScore: opts.atComputeWeatherScore || function() { return 75; },
    // The trip's SHAPE seam. The panel asks the AT's own predicate rather than
    // re-deriving a length test, so the sandbox has to answer it — and it
    // answers it the way the REAL predicate does, including the trap that makes
    // the question worth a seam: an overnight plan is stored as a FRACTIONAL
    // `durationDays` (the distance to the next sunrise), so "longer than a day?"
    // is false for exactly the trips that camp. `camps: false` is the explicit
    // way to say "this trip does not sleep outside", which is the case the
    // campsite rows must not appear for.
    atIsOvernightTrip: opts.atIsOvernightTrip || function(draft) {
      // `camps` is the explicit override: `true` for a group whose subject is
      // another gate and whose draft carries no shape of its own, `false` for
      // the day trip that must NOT get campsite rows.
      if (opts.camps === true) return true;
      if (opts.camps === false) return false;
      var d = draft || {};
      if (d.isOvernight || d.stayOvernight || d.overnight) return true;
      if (d.tripType === 'overnight' || d.duration === 'overnight') return true;
      if (d.durationSource === 'overnight') return true;
      if (typeof d.nights === 'number' && d.nights > 0) return true;
      if (typeof d.durationDays === 'number' && d.durationDays > 1) return true;
      if (typeof d.durationHours === 'number' && d.durationHours >= 18) return true;
      return false;
    },
    atComputeTripScore: opts.atComputeTripScore || function() { return { score: 75, deductions: [] }; },
    PluginKeyAvailability: opts.pluginKeyAvailability || undefined,
    __tdWeatherService: opts.weatherService ? { getWeatherData: opts.weatherService.getWeatherData } : undefined,
    atWxService: opts.atWxService,
    _computePitchScore: opts.computePitchScore,
    atComputeRoutePenalty: opts.atComputeRoutePenalty,
    atComputeSafetyPenalty: opts.atComputeSafetyPenalty,
    atComputeHydrationPenalty: opts.atComputeHydrationPenalty,
    atTripRangeLabel: opts.atTripRangeLabel,
    localStorage: {
      getItem: function(k) { return store[k] != null ? store[k] : null; },
      setItem: function(k, v) { store[k] = String(v); },
    },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  if (typeof opts.atIsPluginEnabled === 'function') sb.atIsPluginEnabled = opts.atIsPluginEnabled;
  else sb.atIsPluginEnabled = function () { return false; };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('ScoreFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountScoreFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountScoreFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('ScoreFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._innerHTML.indexOf('Trip Score') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('at-insp-score-ring') !== -1, 'renders score ring');
  });

  await tester.group('mount populates score from draft', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      // Live weather → no demo state; the badge shows the real score.
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '85', 'score value set');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-badge"'] === '85/100', 'badge set');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Well dialed', 'verdict set');
  });

  await tester.group('no live source is a data gap, not demo data (badge stays the score)', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-badge"'] === '85/100',
      'badge keeps the score — no live source is not demo data');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-badge"'] !== 'DEMO',
      'and never claims DEMO for a data gap');
    // User request: the demo badge carries the demo signal — the verdict
    // keeps showing the REAL score data (score 85 → 'Well dialed').
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Well dialed',
      'verdict keeps the real score advice (no preview copy)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '85', 'score still populated');
  });

  await tester.group('demo/API-key strategy: missing weather key flips badge to DEMO (parity with widget)', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      pluginKeyAvailability: { computeStatus: function() { return { available: false }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const badge = slot._textByFingerprint['data-bind="at-insp-score-badge"'];
    t.assert(badge === 'DEMO', 'badge reads DEMO when weather key missing');
    // User request: the verdict/sub keep showing the real score data — the
    // badge + demo dialog are the only demo signal.
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Well dialed',
      'verdict keeps the real score advice (no demo copy)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-sub"'] === 'Strong readiness. No major concerns. \u2022 Add distance & duration to score Route',
      'sub keeps the real score sub; route honesty note appended (draft has no distance/duration)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '85',
      'score still populated behind the demo badge');
    t.assert(!(slot._textByFingerprint['#at-insp-score-subs|banner'] || ''),
      'no Add API key banner — the badge is the entry point');
  });

  await tester.group('demo/API-key strategy: no demo badge when live weather exists', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-badge"'] === '85/100',
      'no demo badge override when live weather is available');
    t.assert(!(slot._textByFingerprint['#at-insp-score-subs|banner'] || ''),
      'no demo banner when live weather is available');
  });

  await tester.group('designer-draft fallback: no active trip still shows a score', (t) => {
    // User request: the full panel must show info even when the trip is
    // NOT active — it falls back to the trip designer draft
    // (td_shell_designer_draft), the same seam the dashboard ScoreWidget
    // uses. No atReadTripDraft → the designer draft must feed the panel.
    const sb = buildSandbox({
      atReadTripDraft: function() { return null; },
      atComputeWeatherScore: function() { return 88; },
      localStorage: { 'td_shell_designer_draft': '{"origin":"Yosemite","intensity":"mod"}' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '88', 'score from designer draft');
    // No live weather in this sandbox is a data gap, not demo data: the badge
    // keeps the score and the verdict keeps the real advice.
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-badge"'] !== 'Demo data',
      'no Demo data badge without a demo signal');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Well dialed', 'verdict set');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u221212', 'deduction total set');
  });

  await tester.group('single source of truth: live designer state wins over the stale persisted draft', (t) => {
    // User request: the Score panel is opened FROM the designer's env score
    // card (tap-to-full), so it must resolve the SAME live designer state
    // through tdEnvScoreDraft — never a stale td_shell_designer_draft with
    // an old trip range. Here the persisted draft carries a DIFFERENT range
    // (start 2026-03-01) than the live state (2026-08-10); the panel must
    // score the LIVE range.
    const seen = {};
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Old Trip', startDate: '2026-03-01T06:00', durationDays: 9 }; },
      // atComputeWeatherScore is the alias of atComputeTripScore in prod —
      // both honor the draft, so stub them consistently here.
      atComputeWeatherScore: function(draft) {
        return draft && draft.startDate === '2026-08-10T06:00' ? 62 : 15;
      },
      atComputeTripScore: function(draft) {
        seen.draft = draft;
        return { score: draft && draft.startDate === '2026-08-10T06:00' ? 62 : 15, deductions: [] };
      },
      localStorage: {
        // Stale persisted designer draft — must NOT win over live state.
        'td_shell_designer_draft': '{"origin":"Persisted","startDate":"2026-03-01T06:00","durationDays":1}'
      }
    });
    sb.sandbox.window.tdEnvScoreDraft = function () {
      return { origin: 'Live Sierra', startDate: '2026-08-10T06:00', durationDays: 3, intensity: 'mod', activity: 'hike', forecastSource: 'live' };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(seen.draft && seen.draft.startDate === '2026-08-10T06:00',
      'panel scores the LIVE designer range, not the stale persisted range');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '62', 'panel shows the live-range score (62)');
  });

  // User report 2026-10-18: one trip, different scores between the Score
  // widget and the Conditions card. Those surfaces resolve tdEnvScoreDraft;
  // this panel used to hand atComputeTripScore the RAW trip draft (route
  // distance and effort included), so it could show a third number. It must
  // normalize through the same resolver.
  await tester.group('AT/designer draft resolves through the shared score-draft resolver', (t) => {
    const seen = [];
    const sb = buildSandbox({
      atReadTripDraft: function () {
        return {
          origin: 'Trip City', startDate: '2026-08-10T06:00', durationDays: 3,
          activity: 'bike', intensity: 'high', estimatedDistance: 60
        };
      },
      atComputeWeatherScore: function (draft) { seen.push(draft); return 61; },
      atComputeTripScore: function (draft) {
        seen.push(draft);
        return { score: 61, deductions: [] };
      },
    });
    sb.sandbox.window.tdEnvScoreDraft = function (source) {
      if (!source) return null;
      return {
        origin: source.origin, startDate: source.startDate, durationDays: source.durationDays,
        activity: source.activity, intensity: source.intensity,
        distance: Number(source.distance || source.estimatedDistance) || 0,
        forecastSource: 'live'
      };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(seen.length >= 1 && seen[0] && seen[0].distance === 60 && seen[0].activity === 'bike',
      'the panel scores the RESOLVED draft (distance + effort), not the raw trip draft');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '61',
      'and shows the canonical score');
  });

  await tester.group('no draft anywhere: stays in the empty state', (t) => {
    const sb = buildSandbox({ atReadTripDraft: function() { return null; } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'No active trip', 'verdict empty state');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-sub"'] === 'Plan a trip to see a readiness score.', 'sub empty state');
  });

  await tester.group('real deduction rows render with per-penalty reasons', (t) => {
    // User request: the full panel must explain HOW MUCH and WHY each
    // penalty is applied. When the canonical atComputeTripScore returns
    // deductions, the panel renders each one with its amount + why.
    const draft = { origin: 'Yosemite', intensity: 'mod' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 72; },
      atComputeTripScore: function() {
        return {
          score: 72,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 18, pct: 100, why: 'Sustained wind 40 km/h exceeds the 30 km/h threshold — (wind−25)×1.2 = −18' },
            { icon: '🌡', label: 'Temp impact', val: 10, pct: 100, why: 'Feels like 0°C — severity ladder gives −10' }
          ]
        };
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Wind impact') !== -1 && rows.indexOf('Temp impact') !== -1,
      'both deduction rows rendered (got: ' + rows.slice(0, 100) + ')');
    t.assert(rows.indexOf('−18') !== -1 && rows.indexOf('−10') !== -1,
      'row amounts shown (−18 / −10)');
    t.assert(rows.indexOf('exceeds the 30 km/h threshold') !== -1,
      'wind penalty explains why it was applied');
    t.assert(rows.indexOf('severity ladder gives −10') !== -1,
      'temp penalty explains why it was applied');
    // Footer total agrees with the sum of the real rows (28), even though
    // the displayed score (72) would imply 100−72=28 — same in this case.
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u221228',
      'deduction total equals the sum of the real rows (got ' + slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] + ')');
  });

  await tester.group('plugin gates: Gear row + Gear penalty hidden when Gear Pack is disabled', (t) => {
    // User request (2026-08): with the Gear Pack plugin off the Trip Score
    // panel must not render the Gear subrow nor any Gear penalty. The
    // canonical result here still carries a stale Pack row (older bundles)
    // — the panel must drop it from the footer + rows + ring.
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 75; },
      atComputeTripScore: function() {
        return {
          score: 75,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 12, pct: 60, why: 'Sustained wind 34 km/h' },
            { icon: '⚖️', label: 'Pack weight', val: 13, pct: 65, why: 'Pack weight tier penalty' }
          ]
        };
      },
      localStorage: { plugin_gearManager: 'false' },
      weatherService: { getWeatherData: function() { return { current: { temp: 8, wind: 34, rain: 0, uvi: 1 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const gearRow = slot.querySelector('#at-insp-score-row-s2');
    t.assert(gearRow && gearRow.hidden === true, 'Gear subrow hidden when Gear Pack is disabled');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Pack weight') === -1, 'no Pack weight penalty row with Gear Pack disabled');
    t.assert(rows.indexOf('Wind impact') !== -1, 'weather deduction rows still shown');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u221212',
      'footer total excludes the gear penalty (got ' + slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] + ')');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '88',
      'score drops the hidden gear penalty (75 + 13)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Well dialed',
      'verdict reflects the corrected score');
  });

  await tester.group('plugin gates: Gear row + Pack penalty kept when the Gear Pack is enabled', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 75; },
      atComputeTripScore: function() {
        return {
          score: 75,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 12, pct: 60, why: 'Sustained wind 34 km/h' },
            { icon: '⚖️', label: 'Pack weight', val: 13, pct: 65, why: 'Pack weight tier penalty' }
          ]
        };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 8, wind: 34, rain: 0, uvi: 1 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const gearRow = slot.querySelector('#at-insp-score-row-s2');
    t.assert(gearRow && gearRow.hidden === false, 'Gear subrow visible when Gear Pack is enabled');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Pack weight') !== -1, 'Pack weight penalty row rendered when Gear Pack is enabled');
    t.assert(rows.indexOf('Wind impact') !== -1, 'weather rows still rendered');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u221225',
      'footer total counts the gear penalty (12 + 13)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '75', 'score unchanged');
  });

  await tester.group('plugin gates: Campsite quality + pitch blend hidden when the Pitch Guide is disabled', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      camps: true,   // this group exercises the pitch rows, so the trip must camp
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 80; },
      atComputeTripScore: function() {
        return { score: 80, hasLiveWeather: true, deductions: [] };
      },
      localStorage: { plugin_pitch: 'false' },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 10, rain: 0, uvi: 2 } }; } },
      computePitchScore: function() { return 80; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const pitchWrap = slot.querySelector('#at-insp-score-pitch');
    t.assert(pitchWrap && pitchWrap.hidden === true, 'pitch blend section stays hidden');
    const s6Row = slot.querySelector('#at-insp-score-s6');
    t.assert(s6Row && s6Row.hidden === true, 'Campsite quality subrow stays hidden');
    t.assert(!slot._textByFingerprint['#at-insp-score-pitch-detail'], 'no pitch blend detail rendered');
  });

  await tester.group('route row: scored from distance ÷ duration (Route pacing penalty)', (t) => {
    // User request (2026-08): the Route category must be real planning math.
    // The canonical score's 'Route pacing' deduction (distance ÷ duration
    // vs activity capacity) drives the row — no hardcoded 100/100.
    const draft = { origin: 'Yosemite', distance: 50, durationDays: 1, activity: 'hike', intensity: 'mod' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 62; },
      atComputeTripScore: function() {
        return {
          score: 62,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 23, pct: 100, why: 'Sustained wind 44 km/h' },
            { icon: '🗺️', label: 'Route pacing', val: 15, pct: 75, why: '50 km over 1 day = 50.0 km/day — hike capacity ~18 km/day −15' }
          ]
        };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 6, wind: 44, rain: 0, uvi: 1 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s3"'] === '25/100',
      'route row reflects the pacing penalty (100 − 15×5, got ' + slot._textByFingerprint['data-bind="at-insp-score-s3"'] + ')');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Route pacing') !== -1, 'Route pacing deduction row listed');
    t.assert(rows.indexOf('50.0 km/day') !== -1, 'deduction explains the pacing math');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u221238',
      'footer total counts weather + route (23 + 15)');
  });

  await tester.group('route row: 100 only when distance + duration fit the activity', (t) => {
    const draft = { origin: 'Yosemite', distance: 50, durationDays: 5, activity: 'hike', intensity: 'mod' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      atComputeTripScore: function() {
        return { score: 85, hasLiveWeather: true, deductions: [] };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s3"'] === '100/100',
      'feasible route (50 km / 5 days hiking) keeps a true 100/100');
  });

  await tester.group('route row: missing duration cannot be scored (shows —/100 + note)', (t) => {
    // User request: "if duration is not set we cannot really calculate this"
    // — the Route row must read n/a instead of a fabricated 100/100.
    const draft = { origin: 'Yosemite', distance: 50, activity: 'hike', intensity: 'mod' }; // no durationDays
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      atComputeTripScore: function() {
        return { score: 85, hasLiveWeather: true, deductions: [] };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s3"'] === '\u2014/100',
      'route row is n/a when duration is missing (got ' + slot._textByFingerprint['data-bind="at-insp-score-s3"'] + ')');
    t.assert((slot._textByFingerprint['data-bind="at-insp-score-sub"'] || '').indexOf('Add distance & duration to score Route') !== -1,
      'sub tells the user how to unlock the Route score');
  });

  await tester.group('safety row: scored from start time (late-night start → penalty)', (t) => {
    // User request: Safety must reflect night conditions, not a fake 100/100.
    // The canonical 'Night safety' deduction (or the shared helper) drives
    // the row — a 23:30 start carries a deep-night visibility penalty.
    const draft = { origin: 'Yosemite', startDate: '2026-08-23T23:30' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 75; },
      atComputeTripScore: function() {
        return {
          score: 75,
          hasLiveWeather: true,
          deductions: [
            { icon: '🌙', label: 'Night safety', val: 15, pct: 75, why: 'Start at 23:00 — deep-night/pre-dawn visibility −15' }
          ]
        };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 8, wind: 4, rain: 0, uvi: 1 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s4"'] === '85/100',
      'safety row reflects the night penalty (100 − 15, got ' + slot._textByFingerprint['data-bind="at-insp-score-s4"'] + ')');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Night safety') !== -1, 'Night safety deduction row listed');
    t.assert(rows.indexOf('deep-night/pre-dawn visibility') !== -1, 'deduction explains the darkness');
  });

  await tester.group('safety row: missing start time cannot be scored (shows —/100 + note)', (t) => {
    // Without a start time the darkness cannot be computed — Safety must
    // read n/a (—/100) with an honest hint, not a fabricated 100/100.
    const draft = { origin: 'Yosemite', distance: 20, durationDays: 1 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      atComputeTripScore: function() {
        return { score: 85, hasLiveWeather: true, deductions: [] };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 2 } }; } },
      // Shared canonical helper (absent in the demo sandboxes, present here).
      atComputeSafetyPenalty: function() { return { canScore: false, val: 0, why: '' }; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s4"'] === '\u2014/100',
      'safety row is n/a when start time is missing (got ' + slot._textByFingerprint['data-bind="at-insp-score-s4"'] + ')');
    t.assert((slot._textByFingerprint['data-bind="at-insp-score-sub"'] || '').indexOf('Add a start time to score Safety') !== -1,
      'sub tells the user how to unlock the Safety score');
  });

  await tester.group('safety row: daytime start + helper keeps a true 100/100', (t) => {
    const draft = { origin: 'Yosemite', startDate: '2026-08-23T10:00' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      atComputeTripScore: function() {
        return { score: 85, hasLiveWeather: true, deductions: [] };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 2 } }; } },
      atComputeSafetyPenalty: function() { return { canScore: true, val: 0, why: '' }; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s4"'] === '100/100',
      'daytime start with a scorable start time keeps 100/100');
  });

  await tester.group('hydration row: scored from heat × effort (hot weather → penalty)', (t) => {
    // User request: Hydration must reflect water demand, not a fake 100/100.
    // The canonical 'Hydration demand' deduction drives the row — 34°C heat
    // raises fluid loss.
    const draft = { origin: 'Yosemite', distance: 15, durationDays: 1, activity: 'hike', intensity: 'mod' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 72; },
      atComputeTripScore: function() {
        return {
          score: 72,
          hasLiveWeather: true,
          deductions: [
            { icon: '💧', label: 'Hydration demand', val: 5, pct: 25, why: 'Heat 34°C raises fluid demand −5' }
          ]
        };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 34, wind: 8, rain: 0, uvi: 3 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s5"'] === '75/100',
      'hydration row reflects the demand penalty (100 − 5×5, got ' + slot._textByFingerprint['data-bind="at-insp-score-s5"'] + ')');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Hydration demand') !== -1, 'Hydration demand deduction row listed');
    t.assert(rows.indexOf('raises fluid demand') !== -1, 'deduction explains the water math');
  });

  await tester.group('hydration row: missing live weather cannot be scored (shows —/100 + note)', (t) => {
    // Without weather temp the water demand cannot be computed — Hydration
    // must read n/a (—/100) with an honest hint, not a fabricated 100/100.
    const draft = { origin: 'Yosemite', distance: 20, durationDays: 1, activity: 'hike' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      atComputeTripScore: function() { return { score: 85, hasLiveWeather: false, deductions: [] }; },
      weatherService: { getWeatherData: function() { return null; } },
      atComputeHydrationPenalty: function() { return { canScore: false, val: 0, why: '' }; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s5"'] === '\u2014/100',
      'hydration row is n/a when live weather is missing (got ' + slot._textByFingerprint['data-bind="at-insp-score-s5"'] + ')');
    t.assert((slot._textByFingerprint['data-bind="at-insp-score-sub"'] || '').indexOf('Add live weather to score Hydration') !== -1,
      'sub tells the user how to unlock the Hydration score');
  });

  await tester.group('safety row folds the No headlamp penalty into Safety', (t) => {
    // User request: a missing headlamp stacks onto Safety. The canonical
    // emits Night safety 15 + No headlamp 10 — the Safety row must show
    // 100 − (15+10)×5 = 0, not ignore the headlamp row.
    const draft = { origin: 'Yosemite', startDate: '2026-08-23T23:30' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 60; },
      atComputeTripScore: function() {
        return {
          score: 60,
          hasLiveWeather: true,
          deductions: [
            { icon: '🌙', label: 'Night safety', val: 15, pct: 75, why: 'Start at 23:00 — deep-night visibility −15' },
            { icon: '🔦', label: 'No headlamp', val: 10, pct: 50, why: 'No headlamp packed −10' }
          ]
        };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 8, wind: 4, rain: 0, uvi: 1 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s4"'] === '75/100',
      'safety row sums Night safety + No headlamp (100 − 25, got ' + slot._textByFingerprint['data-bind="at-insp-score-s4"'] + ')');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('No headlamp') !== -1 && rows.indexOf('Night safety') !== -1,
      'both deductions listed under Why the score dropped');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u221225',
      'footer total counts both safety rows (15 + 10)');
  });

  await tester.group('seasonal hazards: tick/hunting fold into Safety, never the Weather bar', (t) => {
    // User request: med-level advisories (tick season 🕷️, hunting season
    // 🏹) must apply a penalty. The canonical emits them as deductions —
    // the Safety row sums them (100 − 10×5 = 50) while the Weather bar
    // (wind only: 100 − 6×2.2 ≈ 87) must NOT be inflated by them.
    const draft = { origin: 'Alicante, Spain', startDate: '2026-06-15T10:00' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 60; },
      atComputeTripScore: function() {
        return {
          score: 60,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 6, pct: 48, why: 'Sustained wind 30 km/h exceeds threshold' },
            { icon: '🕷️', label: 'Tick season', val: 5, pct: 25, why: 'Tick season active (Mar–Oct) — body checks & Permethrin advised −5' },
            { icon: '🏹', label: 'Hunting season', val: 5, pct: 25, why: 'Hunting season active (Spain, Oct–Feb) — bright colors advised −5' }
          ]
        };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 1 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s4"'] === '90/100',
      'safety row sums Tick + Hunting season (100 − 10, got ' + slot._textByFingerprint['data-bind="at-insp-score-s4"'] + ')');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s1"'] === '87/100',
      'weather bar counts only wind (100 − 6×2.2 ≈ 87, got ' + slot._textByFingerprint['data-bind="at-insp-score-s1"'] + ')');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Tick season') !== -1 && rows.indexOf('Hunting season') !== -1,
      'both seasonal hazard rows listed under Why the score dropped');
    t.assert(rows.indexOf('Permethrin') !== -1, 'tick deduction carries the advisory why');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u221216',
      'footer total counts wind + both season rows (6 + 5 + 5)');
  });

  await tester.group('seasonal fold: tick season alone scores Safety, off-season leaves 100/100', (t) => {
    // Tick season is scorable from the trip date alone: row present → the
    // Safety row subtracts it even when the helper consults no start time.
    const draft = { origin: 'Yosemite', startDate: '2026-08-15T10:00' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 75; },
      atComputeTripScore: function() {
        return {
          score: 75,
          hasLiveWeather: true,
          deductions: [
            { icon: '🕷️', label: 'Tick season', val: 5, pct: 25, why: 'Tick season active (Mar–Oct) −5' }
          ]
        };
      },
      weatherService: { getWeatherData: function() { return { current: { temp: 18, wind: 8, rain: 0, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s4"'] === '95/100',
      'safety row folds in the tick deduction (−5, got ' + slot._textByFingerprint['data-bind="at-insp-score-s4"'] + ')');
  });

  await tester.group('trip-window badge: shows the start→end range, hidden without a start date', (t) => {
    // User request: the widget carries the trip range as a badge — same
    // range the score covers (start → start + duration).
    const draft = { origin: 'Yosemite', startDate: '2026-08-23T10:00', durationDays: 3 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; },
      atComputeTripScore: function() { return { score: 85, hasLiveWeather: true, deductions: [] }; },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 2 } }; } },
      atTripRangeLabel: function() { return 'Aug 23 – Aug 25'; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const chip = slot.querySelector('#at-insp-score-range');
    t.assert(chip && chip.hidden === false, 'range badge revealed when the draft has a start date');
    t.assert(slot._textByFingerprint['#at-insp-score-range'] === '\uD83D\uDDD3\uFE0F Aug 23 – Aug 25',
      'range badge carries the trip window label (got ' + slot._textByFingerprint['#at-insp-score-range'] + ')');
    // No start date → no range → badge stays hidden.
    const sb2 = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 3 }; },
      atComputeWeatherScore: function() { return 85; },
      atComputeTripScore: function() { return { score: 85, hasLiveWeather: true, deductions: [] }; },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountScoreFull(slot2);
    const chip2 = slot2.querySelector('#at-insp-score-range');
    t.assert(chip2 && chip2.hidden === true, 'range badge hidden when the draft has no start date');
  });

  await tester.group('score grading: alert removed, verdict + category values color by threshold', (t) => {
    // User request: no separate corner alert — the verdict + sub lines
    // already carry the advice. Instead the ring, the verdict line and
    // every category value are color-graded: >=80 green (success),
    // 60–79 amber (warning), <60 red (critical).
    const mk = (score) => buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', distance: 15, durationDays: 1 }; },
      atComputeWeatherScore: function() { return score; },
      atComputeTripScore: function() { return { score: score, hasLiveWeather: true, deductions: [] }; },
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 8, rain: 0, uvi: 2 } }; } }
    });
    const verdictColor = (slot) => slot._nodesByFp['data-bind="at-insp-score-verdict"'] &&
      slot._nodesByFp['data-bind="at-insp-score-verdict"'].style.color;
    // 85 → the alert element no longer exists; verdict graded green.
    let sb = mk(85);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    let slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot.querySelector('#at-insp-score-alert') === null, 'corner alert element removed from the panel');
    t.assert(verdictColor(slot) === 'var(--success,#10b981)',
      'score 85 → verdict graded green (got ' + verdictColor(slot) + ')');
    // 70 → amber.
    sb = mk(70);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(verdictColor(slot) === 'var(--warning,#f59e0b)',
      'score 70 → verdict graded amber (got ' + verdictColor(slot) + ')');
    // 45 → red.
    sb = mk(45);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(verdictColor(slot) === 'var(--critical,#ef4444)',
      'score 45 → verdict graded red (got ' + verdictColor(slot) + ')');
  });

  await tester.group('score reasons: every category explains its score (worst-day multi-day window)', (t) => {
    // User request: each at-insp-score row must have a companion reasoning
    // line below it. The reasons echo the real deduction math AND the trip
    // window length — the score covers the whole trip (worst day).
    const draft = { origin: 'Yosemite', distance: 50, durationDays: 3, activity: 'hike', startDate: '2026-08-23T23:30' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 60; },
      atComputeTripScore: function() {
        return {
          score: 60,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 6, pct: 48, why: 'Sustained wind 30 km/h exceeds threshold' },
            { icon: '⚖️', label: 'Pack weight', val: 10, pct: 50, why: 'Pack 12.0 kg · Standard tier −10' },
            { icon: '🗺️', label: 'Route pacing', val: 15, pct: 75, why: '50 km over 2 days = 25.0 km/day — hike capacity ~18 km/day −15' },
            { icon: '🌙', label: 'Night safety', val: 15, pct: 75, why: 'Start at 23:00 — deep-night visibility −15' },
            { icon: '💧', label: 'Hydration demand', val: 5, pct: 25, why: 'Heat 34°C raises fluid demand −5' }
          ]
        };
      },
      weatherService: { getWeatherData: function() {
        return {
          current: { temp: 12, wind: 30, rain: 0, uvi: 1 },
          days: [
            { peak: { temp: 12, wind: 30, rain: 0, uvi: 1 }, cold: { temp: 6, feel: 4 }, start: { temp: 10, wind: 30 } },
            { peak: { temp: 15, wind: 30, rain: 0, uvi: 1 }, cold: { temp: 8, feel: 6 }, start: { temp: 11, wind: 30 } },
            { peak: { temp: 18, wind: 12, rain: 0, uvi: 1 }, cold: { temp: 9, feel: 7 }, start: { temp: 12, wind: 12 } }
          ]
        };
      } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    // Weather reason: real wind math + the 3-day window.
    const wx = slot._textByFingerprint['#at-insp-score-reason-w'] || '';
    t.assert(wx.indexOf('Wind −6') !== -1, 'weather reason names the wind deduction (−6) — got: ' + wx);
    t.assert(wx.indexOf('3-day window (worst day)') !== -1, 'weather reason mentions the multi-day window');
    t.assert(wx.indexOf('→') !== -1, 'weather reason maps math to the score');
    // Gear reason: pack weight why drives it.
    const gx = slot._textByFingerprint['#at-insp-score-reason-g'] || '';
    t.assert(gx.indexOf('Pack') !== -1 && gx.indexOf('Standard tier') !== -1, 'gear reason explains the pack-weight deduction');
    // Route reason: the pace math.
    const rx = slot._textByFingerprint['#at-insp-score-reason-r'] || '';
    t.assert(rx.indexOf('km/day') !== -1 && rx.indexOf('capacity') !== -1, 'route reason explains the pace vs capacity math');
    // Safety reason: night exposure listed.
    const sx = slot._textByFingerprint['#at-insp-score-reason-s'] || '';
    t.assert(sx.indexOf('Night safety −15') !== -1, 'safety reason names the night penalty — got: ' + sx);
    // Hydration reason: heat math.
    const hx = slot._textByFingerprint['#at-insp-score-reason-h'] || '';
    t.assert(hx.indexOf('raises fluid demand') !== -1 && hx.indexOf('→') !== -1, 'hydration reason explains the heat math');
    // Category values are color-graded by their own score: Safety 85/100
    // (night −15) is green, Hydration 75/100 (heat −5) is amber, Weather
    // 87/100 (wind −6) is green.
    const vColor = (bind) => slot._nodesByFp[bind] && slot._nodesByFp[bind].style.color;
    t.assert(vColor('data-bind="at-insp-score-s4"') === 'var(--success,#10b981)',
      'Safety 85/100 graded green (got ' + vColor('data-bind="at-insp-score-s4"') + ')');
    t.assert(vColor('data-bind="at-insp-score-s5"') === 'var(--warning,#f59e0b)',
      'Hydration 75/100 graded amber (got ' + vColor('data-bind="at-insp-score-s5"') + ')');
    t.assert(vColor('data-bind="at-insp-score-s1"') === 'var(--success,#10b981)',
      'Weather 87/100 graded green (got ' + vColor('data-bind="at-insp-score-s1"') + ')');
    // Campsite reason stays hidden (pitch not scored in this sandbox).
    const cx = slot.querySelector('#at-insp-score-reason-c');
    t.assert(cx && cx.hidden === true, 'campsite reason hidden when the pitch blend is not shown');
    // The weather reason is revealed (hidden=false).
    t.assert(slot.querySelector('#at-insp-score-reason-w').hidden === false, 'weather reason revealed');
  });

  await tester.group('plugin gates: Campsite shown when the Pitch Guide is enabled', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 80; },
      atComputeTripScore: function() {
        return { score: 80, hasLiveWeather: true, deductions: [] };
      },
      localStorage: { plugin_pitch: 'true' },
      camps: true,   // this group gates on the PLUGIN, so the trip must camp
      weatherService: { getWeatherData: function() { return { current: { temp: 12, wind: 10, rain: 0, uvi: 2 } }; } },
      computePitchScore: function() { return 80; },
      // Celestial off in this sandbox — pitch runs with moonIllum null.
      atIsPluginEnabled: function() { return false; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const pitchWrap = slot.querySelector('#at-insp-score-pitch');
    t.assert(pitchWrap && pitchWrap.hidden === false, 'pitch blend section revealed with Pitch Guide enabled');
    const s6Row = slot.querySelector('#at-insp-score-s6');
    t.assert(s6Row && s6Row.hidden === false, 'Campsite quality subrow revealed');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s6"'] === '80/100',
      'campsite quality value set (got ' + slot._textByFingerprint['data-bind="at-insp-score-s6"'] + ')');
    const detail = slot._textByFingerprint['#at-insp-score-pitch-detail'] || '';
    t.assert(detail.indexOf('Campsite quality') !== -1, 'pitch blend detail explains the campsite weight');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-pitch-total"'] === '80/100',
      'pitch blend row shows the blended total like a deduction row (got ' + slot._textByFingerprint['data-bind="at-insp-score-pitch-total"'] + ')');
    t.assert(detail.indexOf('\n') === -1, 'pitch detail is a single line (dedrow why-line, not a text blob)');
  });

  await tester.group('Spanish: verdict/sub/empty copy render in ES, not English', (t) => {
    // The score verdict, advice, and empty-state copy must localize through
    // window.globalT (the same bridge the shell wires at runtime).
    const esDict = {
      'widget.score.verdict.great': 'Bien ajustado',
      'widget.score.verdict.ok': 'Se necesita algo de precaución',
      'widget.score.verdict.tough': 'Condiciones difíciles',
      'widget.score.advice.great': 'Fuerte preparación. Sin preocupaciones importantes.',
      'widget.score.advice.ok': 'Buenas condiciones, pero revisa los avisos meteorológicos.',
      'widget.score.advice.tough': 'Condiciones difíciles: considera posponer o ajustar la ruta.',
      'widget.score.empty.noActiveTrip': 'No hay viaje activo',
      'widget.score.empty.planTrip': 'Planifica un viaje para ver una puntuación de preparación.',
      'widget.score.ded.model': 'Ajuste del modelo',
      'at.score.reason.window': 'Ventana de {n} días (peor día)',
      'at.score.reason.noWxRisk': 'Sin riesgo meteorológico significativo'
    };
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-09-01T06:00', durationDays: 1 }; },
      atComputeWeatherScore: function() { return 85; },
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; } }
    });
    sb.sandbox.window.globalT = function (key) { return esDict[key] || null; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Bien ajustado',
      'verdict in Spanish (got ' + slot._textByFingerprint['data-bind="at-insp-score-verdict"'] + ')');
    t.assert((slot._textByFingerprint['data-bind="at-insp-score-sub"'] || '').indexOf('Fuerte preparación. Sin preocupaciones importantes.') !== -1,
      'advice in Spanish (got ' + slot._textByFingerprint['data-bind="at-insp-score-sub"'] + ')');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] !== 'Well dialed',
      'English verdict is not leaked');

    // Empty state (no draft) also localizes.
    const sb2 = buildSandbox({});
      camps: true,   // this group exercises the pitch rows, so the trip must camp
    sb2.sandbox.window.globalT = function (key) { return esDict[key] || null; };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountScoreFull(slot2);
    t.assert(slot2._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'No hay viaje activo',
      'empty-state verdict in Spanish (got ' + slot2._textByFingerprint['data-bind="at-insp-score-verdict"'] + ')');
  });

  // User report (2026-09): the full panel re-derived the campsite blend
  // from its OWN weather fetch + _computePitchScore call, so its blend
  // numbers could disagree with the ring (which the canonical computed
  // from a different payload). The canonical now reports the exact blend
  // inputs (pitchBlend) — the panel must reuse them and not re-fetch.
  await tester.group('shape gate: a trip that does not camp gets no campsite rows', (t) => {
    // User: "dont show … [the pitch blend] or [Campsite quality] if there we are
    // not camping (overnight)". Both rows describe sleeping outside, so on a trip
    // that never sleeps outside they are scoring something the trip does not do
    // — a 7-hour walk carried a "Campsite quality 95/100" row.
    //
    // The Pitch Guide is ON and the weather is live in this fixture, so the ONLY
    // thing withholding the rows is the trip's shape. That is the point: the
    // plugin gate and the shape gate are independent, and a group that only ever
    // turns the plugin off cannot tell them apart.
    const dayDraft = { origin: 'Yosemite', durationDays: 0.4, durationHours: 7 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return dayDraft; },
      atComputeWeatherScore: function() { return 80; },
      atComputeTripScore: function() { return { score: 80, hasLiveWeather: true, deductions: [] }; },
      localStorage: { plugin_pitch: 'true' },
      weatherService: { getWeatherData: function() { return { current: { temp: 21, wind: 8, rain: 0, uvi: 4 } }; } },
      computePitchScore: function() { return 92; },
      camps: false,   // a 7-hour day trip: the plugin is on, the trip does not camp
      atIsPluginEnabled: function() { return false; },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    const pitchWrap = slot.querySelector('#at-insp-score-pitch');
    const s6Row = slot.querySelector('#at-insp-score-s6');
    t.assert(pitchWrap && pitchWrap.hidden === true,
      'a day trip shows no Pitch quality blend, even with the Pitch Guide enabled and live weather');
    t.assert(s6Row && s6Row.hidden === true,
      '…and no Campsite quality subrow beside it');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s6'] === undefined
      || slot._textByFingerprint['data-bind="at-insp-score-s6"'] === '--',
      '…and the campsite cell keeps its empty reading rather than a score for a camp that is not happening');
    // The TRIP score is untouched: this gate removes two sub-scores, not the
    // ring. A day trip still has a safety score worth stating.
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '80',
      'the trip score itself is unaffected — only the campsite sub-scores are withheld');
  });

  await tester.group('canonical pitchBlend drives the blend section (no second fetch)', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      camps: true,   // this group exercises the pitch rows, so the trip must camp
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 82; },
      atComputeTripScore: function() {
        return {
          score: 82,
          hasLiveWeather: true,
          pitchBlend: { weather: 80, pitch: 92, weight: 0.15 },
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 8, pct: 40, why: 'Sustained wind 32 km/h — (wind−25)×1.2 = −8' }
          ]
        };
      },
      atIsPluginEnabled: function() { return true; }
      // Deliberately NO weatherService and NO _computePitchScore: with the
      // canonical pitchBlend present the panel must not need its own fetch.
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '82',
      'ring shows the canonical blended score (82)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-dedtotal"'] === '\u22128',
      'footer total equals the real row sum (−8)');
    const detail = slot._textByFingerprint['#at-insp-score-pitch-detail'] || '';
    t.assert(detail.indexOf('Weather safety 80/100') !== -1 && detail.indexOf('Campsite quality 92/100') !== -1,
      'blend detail uses the CANONICAL numbers (80 weather · 92 campsite), no re-derivation (got: ' + detail + ')');
    //
    // This row is the PITCH component at 15% weight, so it states the PITCH
    // score — the same 92 the subrow below it and the blend detail line both
    // state. It used to assert '82/100', which is the trip's TOTAL: two
    // different numbers under two labels describing the same thing, with
    // "Campsite quality 92/100" sitting directly under "Pitch quality blend
    // (15%) 82/100" (user: "both scores should be the same right ? one is
    // 95/100 and the other is 80/100"). The total is not lost — it is on the
    // ring, which is where a total belongs.
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-pitch-total"'] === '92/100',
      'the pitch blend row states the PITCH score, not the trip total — one fact, one number');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-pitch-total"']
      === slot._textByFingerprint['data-bind="at-insp-score-s6"'],
      '…so the blend row and the Campsite subrow can never disagree');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-s6"'] === '92/100',
      'Campsite quality subrow shows the canonical pitch (92/100)');
  });

  // Data-consistency class fix: the full panel's weather fetch must route
  // through the canonical AT accessor (window.atWxService) like every other
  // AT surface — a stomped legacy mock left on __tdWeatherService must not
  // feed the fallback blend re-derivation.
  await tester.group('weather fetch reclaims atWxService (never reads a stomped legacy mock)', (t) => {
    const captured = [];
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      camps: true,   // this group exercises the pitch rows, so the trip must camp
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 80; },
      atComputeTripScore: function() {
        // Older-bundle shape: no pitchBlend field → the panel falls back to
        // re-deriving from its own fetch (must be the LIVE bridge).
        return { score: 80, hasLiveWeather: true, deductions: [] };
      },
      atIsPluginEnabled: function() { return true; },
      // Stomped mock on the legacy seam (would report temp 5°C).
      weatherService: { getWeatherData: function() { return { current: { temp: 5, wind: 40, rain: 90 } }; } },
      // The live bridge the canonical accessor returns (temp 30°C).
      atWxService: function() {
        return { getWeatherData: function() { return { current: { temp: 30, wind: 10, rain: 0 } }; } };
      },
      computePitchScore: function(d) { captured.push(d); return 90; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(captured.length === 1, 'pitch re-derivation ran exactly once');
    t.assert(captured[0] && captured[0].temp === 30,
      'blend input comes from the atWxService LIVE payload (temp 30), not the stomped mock (temp 5) — got ' + (captured[0] && captured[0].temp));
  });

  // Localization (user request 2026-09): the deduction-row labels,
  // category subrows and panel chrome must render in the active locale —
  // the canonical keeps English labels for internal grouping, so the
  // RENDER layer maps them through i18n keys.
  await tester.group('Spanish: deduction labels + panel chrome localize', (t) => {
    const esDict = {
      'widget.title.tripScore': 'Puntuación del Viaje',
      'widget.score.cat.weather': 'Clima',
      'widget.score.cat.gear': 'Equipo',
      'widget.score.whyTitle': 'Por qué bajó la puntuación',
      'widget.score.base': 'Puntuación base',
      'widget.score.deductions': 'Deducciones',
      'widget.score.ded.wind': 'Impacto del viento',
      'widget.score.ded.temp': 'Impacto de temperatura',
      'widget.score.ded.hydration': 'Demanda de hidratación',
      'widget.score.ded.whyTemp': 'Penalización de temperatura / sensación térmica'
    };
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 72; },
      atComputeTripScore: function() {
        return {
          score: 72,
          hasLiveWeather: true,
          deductions: [
            { icon: '💨', label: 'Wind impact', val: 18, pct: 100, why: 'Sustained wind 40 km/h — (wind−25)×1.2 = −18' },
            { icon: '💧', label: 'Hydration demand', val: 8, pct: 40, why: 'Hydration from heat × effort' }
          ]
        };
      }
    });
    sb.sandbox.window.globalT = function (key) { return esDict[key] || null; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._innerHTML.indexOf('Puntuación del Viaje') !== -1, 'panel title localized (got Trip Score? ' + (slot._innerHTML.indexOf('Trip Score') !== -1) + ')');
    t.assert(slot._innerHTML.indexOf('>Clima<') !== -1, 'Weather category label localized to Clima');
    t.assert(slot._innerHTML.indexOf('>Equipo<') !== -1, 'Gear category label localized to Equipo');
    t.assert(slot._innerHTML.indexOf('Por qué bajó la puntuación') !== -1, '“Why the score dropped” subhead localized');
    const rows = slot._textByFingerprint['#at-insp-score-dedlist'] || '';
    t.assert(rows.indexOf('Impacto del viento') !== -1 && rows.indexOf('Impacto de temperatura') === -1 && rows.indexOf('Wind impact') === -1,
      'deduction row label localized (Impacto del viento, not Wind impact)');
    t.assert(rows.indexOf('Demanda de hidratación') !== -1, 'Hydration deduction label localized');
    t.assert(slot._innerHTML.indexOf('Puntuación base') !== -1 && slot._innerHTML.indexOf('Deducciones') !== -1,
      'base/deductions footer labels localized');
  });

  await tester.group('stored score on a passed window shows the score with a Stale chip', (t) => {
    const draft = { origin: 'Yosemite', startDate: '2020-01-01T08:00:00', durationDays: 1 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 82; },
      atComputeTripScore: function() {
        return { score: 82, hasLiveWeather: false, stale: true, deductions: [] };
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '82',
      'stored score is shown instead of an empty state');
    const chip = slot._nodesByFp['data-bind="at-insp-score-stale"'];
    t.assert(chip && chip.hidden === false, 'stale chip is visible');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-stale"'] === 'Stale',
      'stale chip reads Stale');
    t.assert(/trip window has passed/i.test(slot._textByFingerprint['data-bind="at-insp-score-sub"'] || ''),
      'sub explains the trip window has passed');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountScoreFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
