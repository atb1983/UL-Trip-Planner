/**
 * InsightsWidget.tests.js — Insights & Warnings overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks.
 *   4. Unmount clears slot.
 *   5. Handles empty advisories gracefully.
 *
 * Run:    node src/views/widgets/InsightsWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'InsightsWidget.mjs'), 'utf8');
// The opportunity engine reads the trip's effort grade from the shared service
// (src/services/EffortGrade.mjs). stripEsm drops the module's import (the vm
// has no loader), so the sandbox installs the REAL module and re-creates the
// named binding from it — an undefined `effortGrade` would throw inside the
// engine's own guards and silently derive no opportunities at all.
// D18 (audit PR-SEP-11): the pitch scorers moved to insightsPitchScoring.mjs,
// shared with InsightsFullWidget. stripEsm drops that import too, so the REAL
// module is installed and its named bindings re-created — the same shape as the
// effort-grade bridge below. Without it every pitch advisory threw on
// `_pitchWorstNight is not defined`, which is the harness being wrong about
// the app rather than the app being wrong: the module is imported for real.
const pitchSrc = fs.readFileSync(path.join(WIDGET_DIR, 'insightsPitchScoring.mjs'), 'utf8');
function installPitchScoring(sb) {
  // Running the module source in the SAME context makes its functions context
  // globals, which the widget's own source (also run there) can then see — the
  // mechanism the effort-grade bridge uses, for the same reason.
  vm.runInContext(stripEsm(pitchSrc), sb);
}
const weatherHazardsSrc = fs.readFileSync(path.join(WIDGET_DIR, '../../services/WeatherHazards.mjs'), 'utf8');
function installWeatherHazards(sb) {
  // The REAL hazards owner, installed the same way the effort grade is: running
  // its source in the SAME context publishes window.WeatherHazards, so the widget
  // resolves tripWindowFromDraft / relationForTime / resolveSlotWhen /
  // hazardTimeLabel against the shipping implementations rather than a stub.
  // Without this the widget's out-of-window branch never runs at all — which is
  // how nine duplicate "Later today" cards shipped with a green suite.
  vm.runInContext(stripEsm(weatherHazardsSrc), sb);
}
// The shared plugin-enabled owner (js/plugin-enabled.mjs). stripEsm drops the
// widget's import, so the REAL module is installed here exactly as the pitch
// scorers and the hazards owner are — a missing bridge would leave
// `isPluginEnabled` undefined in the vm and every celestial/weather gate would
// throw instead of answering, i.e. the harness would be wrong about the app.
const pluginEnabledSrc = fs.readFileSync(path.join(__dirname, '../../../js/plugin-enabled.mjs'), 'utf8');
function installPluginEnabled(sb) {
  vm.runInContext(stripEsm(pluginEnabledSrc), sb);
}
const effortGradeSrc = fs.readFileSync(path.join(WIDGET_DIR, '../../services/EffortGrade.mjs'), 'utf8');
function installEffortGrade(sb) {
  vm.runInContext(stripEsm(effortGradeSrc), sb);
  const api = sb.window.EffortGrade;
  sb.effortGrade = api.effortGrade;
  sb.normalizeGrade = api.normalizeGrade;
  sb.activityGrade = api.activityGrade;
  sb.isHighEffort = api.isHighEffort;
  sb.isLowEffort = api.isLowEffort;
  sb.EFFORT_LEVELS = api.EFFORT_LEVELS;
  sb.DEFAULT_EFFORT = api.DEFAULT_EFFORT;
}

function buildMockSlot(opts) {
  opts = opts || {};
  const listeners = {};
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _listeners: listeners,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    addEventListener: function (type, fn) {
      if (!opts.withEvents) return;
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener: function (type, fn) {
      if (!opts.withEvents || !listeners[type]) return;
      listeners[type] = listeners[type].filter(function (f) { return f !== fn; });
    },
    _dispatchClick: function (ev) {
      ev = ev || { target: null };
      if (!listeners.click) return;
      listeners.click.slice().forEach(function (fn) { fn(ev); });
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
        // Elements starting with a `hidden` attribute initialize hidden=true
        // (e.g. the trip-window badge) — mount reveals them via `.hidden`.
        const rest = this._innerHTML.slice(idx + tag.length);
        const initHidden = /^[^>]*\bhidden\b/.test(rest);
        return this._mkNode('#' + id, initHidden);
      }
      const classMatch = /^\.([\w-]+)$/.exec(selector);
      if (classMatch) {
        if (this._innerHTML.indexOf('class="' + classMatch[1]) === -1) return null;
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
      if (!self._nodesByFp) self._nodesByFp = {};
      if (self._nodesByFp[fp]) return self._nodesByFp[fp];
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _attrs: {},
        hidden: !!initHidden,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(node._attrs, k) ? node._attrs[k] : null; },
        setAttribute(k, v) { node._attrs[k] = String(v); },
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
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    __tdWeatherService: opts.weatherService || null,
    PluginKeyAvailability: opts.pluginKeyAvailability || null,
    atTripRangeLabel: opts.atTripRangeLabel,
    globalOpenPreferencesModal: opts.globalOpenPreferencesModal || function() {},
    globalOpenWidgetFullPanel: opts.globalOpenWidgetFullPanel || function() {},
    parseFeel: function(feel, fallback) {
      if (typeof feel === 'number') return feel;
      if (feel == null) return fallback;
      var parsed = parseFloat(String(feel));
      return isNaN(parsed) ? fallback : parsed;
    },
    _computePitchScore: function(d) {
      var score = 100;
      if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
      else if (d.windSpeed > 15) score -= 8;
      if (d.rain > 50) score -= 20;
      else if (d.rain > 30) score -= 10;
      else if (d.rain > 15) score -= 4;
      if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
      else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
      if (d.temp < 0) score -= 15;
      else if (d.temp < 5) score -= 8;
      if (d.temp > 36) score -= 22;
      else if (d.temp > 32) score -= 14;
      else if (d.temp > 28) score -= 7;
      return Math.max(15, Math.min(100, Math.round(score)));
    },
    // TEMPLATE builds through BaseWidget chrome at module load — stub it.
    BaseWidget: {
      header: function(icon, title, badge, o) {
        return '<div class="w-head">' + (icon || '') + '<span>' + title + '</span>' +
          (o && o.metaHtml ? o.metaHtml : '') + '</div>';
      },
      container: function(inner, cls) { return '<div class="widget ' + (cls || '') + '">' + inner + '</div>'; },
    },
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  installEffortGrade(sb);
  installPluginEnabled(sb);
  installPitchScoring(sb);
  if (opts.weatherHazards !== false) installWeatherHazards(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('InsightsWidget.mjs: static source check', (t) => {
    // D18 replaced "no imports" with "imports ONLY the one owner". The widget was
    // already a real ES module (explicit `export`s; the window bridge is kept
    // only for legacy callers), so "no imports" was a snapshot of this file, not
    // a constraint — and it is what let the pitch scorers be copied in here in
    // the first place.
    const imports = [...mjsSrc.matchAll(/^\s*import\s+\{([^}]*)\}\s+from\s+'([^']+)'/gm)];
    // Two deliberate imports, asserted as a SET: the pitch scorers (D18) and
    // the shared plugin-enabled owner (js/plugin-enabled.mjs). The original
    // assertion was a count of 1, written to stop the pitch scorers being
    // re-copied into this file — a count cannot express "these two and no
    // others", so a third copy would have satisfied a count check too.
    // Three deliberate imports now: the pitch scorers (D18), the shared
    // plugin-enabled owner, and GearPackCore (the one owner of "does this trip
    // bring a pet" — the processionary advisory is gated on it, and a second
    // copy of that rule would let the warning and the pack disagree).
    t.assert(imports.length === 3, 'exactly three imports (pitch scorers + plugin owner + trip party); found ' + imports.length);
    const importPaths = imports.map((x) => x[2]).sort();
    t.assert(importPaths[0] === '/js/plugin-enabled.mjs'
      && importPaths[1] === '/js/widgets/GearPackCore.mjs'
      && importPaths[2] === '/js/widgets/insightsPitchScoring.mjs',
      'the imports are the three shared owners, got ' + JSON.stringify(importPaths));
    t.assert(!/function is(?:Weather|Celestial|Pitch)PluginEnabled/.test(mjsSrc),
      'no private plugin-enabled copy survives in this file — the shared owner is the only one');
    // Pine processionary, for a trip that brings a dog (user request). The
    // branch is date-gated AND pet-gated, and the pet answer comes from
    // GearPackCore — this suite strips module imports, so it pins the WIRING
    // (which months, which gate, which severity) rather than running the branch.
    t.assert(/if \(month >= 0 && month <= 5 && _tripBringsPet\(draft\)\)/.test(mjsSrc),
      'the processionary advisory is gated on Feb\u2013Jun AND on the trip bringing a pet');
    t.assert(/if \(month >= 0 && month <= 5 && _tripBringsPet\(draft\)\) \{[\s\S]{0,500}?widget\.insights\.adv\.caterpillar'[\s\S]{0,400}?severity: 'med'/.test(mjsSrc),
      'and it lands as a MED warning (the row the hazard review counts), not an advice-only line');
    t.assert(/typeof _hasCompanionPet === 'function' && _hasCompanionPet\(draft\) === true/.test(mjsSrc),
      'the pet gate resolves through GearPackCore\u2019s one answer, never a private copy');
    t.assert(/window\.mountInsightsWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.__tdDesignerDraftKey \|\| window\.AT_DRAFT_KEY \|\| 'td_shell_designer_draft'/.test(mjsSrc),
      'draft key resolves through the canonical override (__tdDesignerDraftKey / AT_DRAFT_KEY)');
    t.assert(/window\.unmountInsightsWidget\s*=/.test(mjsSrc), 'unmount attached');
  });

  await tester.group('mount renders insights card markup', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    t.assert(slot._innerHTML.indexOf('Trip Insights') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-advice-list') !== -1, 'renders advice list');
    t.assert(slot._innerHTML.indexOf('ov-insight-summary') !== -1, 'renders summary block');
  });

  await tester.group('weather-independent: valuation badge derives from advisories without live weather', (t) => {
    // User request (2026-08 rev): the Insights badge carries the trip-insight
    // VALUATION (excellent/good/ok/careful/avoid) instead of a data-source
    // label. Without live weather the card shows its real advisories
    // (lunar/seasonal/gear) and the badge reflects their severity profile —
    // no API-key CTA wiring (the card is weather-independent).
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test"}' },
      pluginKeyAvailability: { computeStatus: function() { return { available: false }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const badgeText = slot._textByFingerprint['#ov-insight-badge'] || '';
    t.assert(['Excellent', 'Good', 'OK', 'Careful', 'Avoid'].indexOf(badgeText) !== -1,
      'badge reads a valuation word, not a data-source label (got "' + badgeText + '")');
    t.assert(/^[^\s]+\s[^\s]+$/.test(badgeText) === false || badgeText.length > 0,
      'badge text populated');
    t.assert(!/DemoDataDialog\.open/.test(mjsSrc) && !/globalOpenPreferencesModal\(\s*['"]apikeys['"]\s*\)/.test(mjsSrc),
      'no API-key CTA wiring remains in the widget (source check)');
    t.assert(slot._innerHTML.indexOf('ov-advice-list') !== -1, 'advisories still render without weather');
  });

  await tester.group('user request: valuation badge grades severity from live advisories', (t) => {
    // User request (2026-08 rev): with live weather the badge shows the
    // trip-insight valuation derived from the advisory severity profile
    // (green → red as the window gets riskier).
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' },
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const badgeText = slot._textByFingerprint['#ov-insight-badge'] || '';
    t.assert(['Excellent', 'Good', 'OK', 'Careful', 'Avoid'].indexOf(badgeText) !== -1,
      'badge reads a valuation word (got "' + badgeText + '")');
    t.assert(badgeText !== 'Live data' && badgeText !== 'DEMO',
      'the data-source label is gone from the badge (got "' + badgeText + '")');
    // Direct seam check: severity profile → valuation mapping.
    const val = sb.sandbox.window.InsightsWidgetAdvisories.valuation;
    t.assert(val([{ severity: 'high' }, { severity: 'high' }]) === 'avoid', '2 high advisories → avoid');
    t.assert(val([{ severity: 'high' }]) === 'careful', '1 high advisory → careful');
    t.assert(val([{ severity: 'med' }, { severity: 'med' }]) === 'ok', '2 med advisories → ok');
    t.assert(val([{ severity: 'med' }]) === 'good', '1 med advisory → good');
    t.assert(val([{ severity: 'low' }, { severity: 'low' }]) === 'excellent', 'only low advisories → excellent');
  });

  await tester.group('partition: out-of-window peaks never join the trip risk profile', (t) => {
    // User report 2026-11: one payload read "9 advisories found for your trip
    // window" in this card and "4 for your trip window · 5 outside" in the
    // full panel, because the card counted and drew every advisory together.
    // The partition is the ONE rule both surfaces now read.
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const part = sb.sandbox.window.InsightsWidgetAdvisories.partition([
      { icon: '🌬️', title: 'Strong winds 38 km/h', severity: 'med' },
      { icon: '🌧️', title: 'High rain probability 90%', severity: 'high' },
      { icon: '🌧️', title: 'Heavy rain up to 87% at Mon Nov 9 13:00', severity: 'med', outsideTrip: true },
      { icon: '🛰️', title: 'Starlink pass', severity: 'low', outsideTrip: true },
    ]);
    t.assert(part.inWin.length === 2 && part.outWin.length === 2,
      'two scopes, split on outsideTrip (got ' + part.inWin.length + ' / ' + part.outWin.length + ')');
    t.assert(part.high === 1 && part.med === 1 && part.low === 0,
      'severity counts cover the trip window only (got ' + part.high + '/' + part.med + '/' + part.low + ')');
  });

  await tester.group('trip-window badge: shows the start→end range, hidden without a start date', (t) => {
    // User request: the widget carries the trip range as a badge — same
    // range the advisories + score cover (start → start + duration).
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      atTripRangeLabel: function() { return 'Aug 23 – Aug 25'; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot, { draft: { origin: 'Test', startDate: '2026-08-23T10:00', durationDays: 3 } });
    const chip = slot.querySelector('#ov-insight-range');
    t.assert(chip && chip.hidden === false, 'range badge revealed when the draft has a start date');
    t.assert(slot._textByFingerprint['#ov-insight-range'] === '\uD83D\uDDD3\uFE0F Aug 23 – Aug 25',
      'range badge carries the trip window label (got ' + slot._textByFingerprint['#ov-insight-range'] + ')');
    // No start date → no range → badge stays hidden.
    const sb2 = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountInsightsWidget(slot2, { draft: { origin: 'Test', durationDays: 3 } });
    const chip2 = slot2.querySelector('#ov-insight-range');
    t.assert(chip2 && chip2.hidden === true, 'range badge hidden when the draft has no start date');
  });

  await tester.group('whole-trip window: warnings read the SAME worst-day data as the score', (t) => {
    // User report: the score showed “Rain probability 100% … −20” but the
    // insights listed only wind + freezing — the card read TODAY's current
    // while the score aggregates the forecast days to the worst real day.
    // The widget fetch must route through atAggregateWeather (when the
    // shared helper is loaded) so a rain day later in the trip is warned.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' },
      weatherService: {
        getWeatherData: function() {
          // Today benign; day 2 of the window has the gale/freeze/rain.
          return {
            current: { wind: 5, temp: 15, rain: 0, feel: 15, uvi: 0 },
            days: [
              { start: { wind: 5, temp: 12, rain: 0 }, peak: { wind: 6, temp: 16, rain: 0 }, cold: { wind: 4, temp: 6, rain: 0 } },
              { start: { wind: 60, temp: -8, rain: 90 }, peak: { wind: 72, temp: -10, rain: 100, feel: -22 }, cold: { wind: 50, temp: -14, rain: 80 } }
            ]
          };
        }
      }
    });
    // Mirror of the canonical worst-day fold (same contract the real helper
    // implements in ActiveTripView.mjs).
    sb.sandbox.window.atAggregateWeather = function (wData) {
      if (!wData || !Array.isArray(wData.days) || !wData.days.length) return wData;
      var best = null, bestPen = -1;
      for (var i = 0; i < wData.days.length; i++) {
        var d = wData.days[i];
        if (!d) continue;
        var slots = [d.start, d.peak, d.cold];
        var cur = null;
        for (var j = 0; j < slots.length; j++) {
          var s = slots[j];
          if (!s || typeof s.temp !== 'number') continue;
          if (!cur) cur = { temp: s.temp, wind: s.wind || 0, rain: s.rain || 0, uvi: s.uvi || 0, feel: s.feel != null ? s.feel : s.temp };
          else {
            if (s.temp > cur.temp) cur.temp = s.temp;
            if ((s.wind || 0) > cur.wind) cur.wind = s.wind;
            if ((s.rain || 0) > cur.rain) cur.rain = s.rain;
            if ((s.feel != null ? s.feel : s.temp) < cur.feel) cur.feel = s.feel != null ? s.feel : s.temp;
            if ((s.uvi || 0) > cur.uvi) cur.uvi = s.uvi;
          }
        }
        if (!cur) continue;
        var pen = (cur.wind >= 30 ? Math.round((cur.wind - 25) * 1.2) : 0) + (cur.rain >= 30 ? Math.round(cur.rain / 5) : 0) + (cur.temp >= 35 ? 8 : (cur.feel <= 0 ? 20 : 0));
        if (pen > bestPen) { bestPen = pen; best = { current: cur }; }
      }
      return best ? { current: best.current, days: wData.days, dayCount: wData.days.length } : wData;
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({});
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('High rain probability 100%') !== -1,
      'worst-day rain (100%) surfaces in the warnings (got: ' + list.slice(0, 120) + ')');
    t.assert(list.indexOf('Gale-force winds 72') !== -1,
      'worst-day gale (72 km/h) still surfaces');
    t.assert(list.indexOf('Freezing conditions') !== -1,
      'worst-day freeze (−22°C feels) still surfaces');
  });

  await tester.group('precipitation AMOUNT: a heavy block warns at low probability', (t) => {
    // "How heavy" is its own hazard: 12 mm per 3h at 10% chance soaked the
    // trip while the probability rows (which start at 30%) stayed silent.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' },
      weatherService: {
        getWeatherData: function() {
          return { current: { wind: 5, temp: 12, rain: 10, precipMm: 12, snowMm: 0, visibility: 700, feel: 12, uvi: 1 } };
        },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({});
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('Heavy rain') !== -1,
      'the amount raises a Heavy-rain advisory (got: ' + list.slice(0, 140) + ')');
    t.assert(list.indexOf('12 mm') !== -1, 'the advisory states the millimetres');
    t.assert(list.indexOf('Moderate rain chance') === -1 && list.indexOf('High rain probability') === -1,
      '10% probability raises no probability advisory — the amount is the evidence');
    t.assert(list.indexOf('Fog') !== -1 && list.indexOf('700 m') !== -1,
      'visibility under 1 km raises the fog advisory with its metres');

    // A probability-only payload keeps the old behaviour: no amount rows.
    const dry = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' },
      weatherService: {
        getWeatherData: function() {
          return { current: { wind: 5, temp: 12, rain: 60, feel: 12, uvi: 1 } };
        },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), dry.sandbox);
    const drySlot = buildMockSlot({});
    dry.sandbox.window.mountInsightsWidget(drySlot);
    const dryList = drySlot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(dryList.indexOf('Heavy rain') === -1 && dryList.indexOf('Fog') === -1,
      'no stated amount / visibility raises no amount or fog advisory');
  });

  await tester.group('Spanish: advisory titles/subs render in ES through globalT', (t) => {
    // Advisory copy localizes via window.globalT (the same bridge the shell
    // wires at runtime). Provide an ES dict so the derived warnings read in
    // Spanish instead of the English fallback.
    const esDict = {
      'widget.insights.adv.gale': 'Vientos huracanados de {n} km/h',
      'widget.insights.adv.galeSub': 'Espera problemas de estabilidad. Evita crestas expuestas y asegura todo el equipo.',
      'widget.insights.adv.freezing': 'Condiciones de congelación: sensación de {n}°C',
      'widget.insights.adv.freezingAir': 'Condiciones de congelación: {t}°C',
      'widget.insights.adv.freezingBoth': 'Condiciones de congelación: {t}°C, sensación de {n}°C',
      'widget.insights.adv.freezingBothReal': 'Condiciones de congelación: {t}°C, sensación real {n}°C',
      'widget.insights.adv.coldAir': 'Temperaturas frías: {t}°C',
      'widget.insights.adv.coldBoth': 'Temperaturas frías: {t}°C, sensación de {n}°C',
      'widget.insights.adv.coldBothReal': 'Temperaturas frías: {t}°C, sensación real {n}°C',
      'widget.insights.adv.freezingSub': 'Riesgo de pérdida rápida de energía e hipotermia. Lleva capas aislantes y gorro de abrigo.',
      'widget.insights.adv.noWarnings': 'Sin avisos activos',
      'widget.insights.adv.noWarningsSub': 'Las condiciones parecen despejadas para la ventana de tu viaje. Vuelve a comprobarlo antes de salir.'
    };
    const sb = buildSandbox({
      locale: 'es',
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      weatherService: {
        getWeatherData: function() {
          return {
            current: { wind: 50, temp: -3, rain: 0, feel: -6, uvi: 0 },
            days: [{ start: { wind: 45, temp: -2, rain: 0 }, peak: { wind: 50, temp: -4, rain: 0, feel: -6 }, cold: { wind: 40, temp: -8, rain: 0 } }]
          };
        }
      }
    });
    sb.sandbox.window.globalT = function (key) { return esDict[key] || null; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({});
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('Vientos huracanados de 50 km/h') !== -1,
      'gale advisory title in Spanish (got: ' + list.slice(0, 120) + ')');
    // The freezing row states the air low through the ES catalog. The air
    // (-8°C) is colder than the provider feel (-6°C), so the row names the air
    // reading alone — it must not advertise the warmer feel under a freezing
    // warning, and it must not fall back to English either.
    t.assert(list.indexOf('Condiciones de congelación: -8°C') !== -1,
      'freezing advisory title in Spanish, air reading (got: ' + list.slice(0, 160) + ')');
    t.assert(list.indexOf('Gale-force winds') === -1,
      'English advisory title is not leaked');
  });

  await tester.group('card tap opens the full version in the right inspector', (t) => {
    // User request: tapping the Insights & Warnings card opens the FULL
    // version in the modal right panel — the same globalOpenWidgetFullPanel
    // contract the Forecast widget uses. Interactive controls (⋯ menu,
    // buttons) keep their own actions; unmount removes the handler.
    const calls = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      globalOpenWidgetFullPanel: function (name) { calls.push(name); }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({ withEvents: true });
    sb.sandbox.window.mountInsightsWidget(slot);
    // Card-background tap → full panel.
    slot._dispatchClick({ target: { closest: function () { return null; } }, stopPropagation: function () {} });
    t.assert(calls.length === 1 && calls[0] === 'Insights',
      'card tap opens the full panel via globalOpenWidgetFullPanel("Insights")');
    // Interactive control tap → ignored (⋯ trigger / buttons own their tap).
    slot._dispatchClick({ target: { closest: function () { return { tagName: 'BUTTON' }; } }, stopPropagation: function () {} });
    t.assert(calls.length === 1,
      'interactive control tap does NOT open the full panel');
    // Unmount removes the handler.
    sb.sandbox.window.unmountInsightsWidget(slot);
    slot._dispatchClick({ target: { closest: function () { return null; } }, stopPropagation: function () {} });
    t.assert(calls.length === 1,
      'unmount removes the tap handler');
  });

  await tester.group('mount populates high/med/low counts from advisories', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-insight-high"'] && slot._textByFingerprint['data-bind="ov-insight-high"'].indexOf('HIGH') !== -1,
      'high count includes HIGH label');
    t.assert(slot._textByFingerprint['data-bind="ov-insight-med"'] && slot._textByFingerprint['data-bind="ov-insight-med"'].indexOf('MED') !== -1,
      'med count includes MED label');
    // User request: the panel must also count the green (low) advisories.
    // The moonlight tip falls back to low when lunar data is unavailable,
    // so the low count is always >=1 in this sandbox.
    const low = slot._textByFingerprint['data-bind="ov-insight-low"'] || '';
    t.assert(/[1-9]\d* LOW/.test(low),
      'low count includes a numeric LOW label (got "' + low + '")');
    // The summary row carries a green .low span as a third member.
    t.assert(slot._innerHTML.indexOf('class="low"') !== -1 && slot._innerHTML.indexOf('ov-insight-low') !== -1,
      'summary count row contains the green low span');
  });

  await tester.group('demo mode no longer fabricates a red advisory; list reflects real advisories', (t) => {
    // User request (2026-08): the fabricated "Severe weather watch (demo)"
    // red advisory was removed. Demo mode now shows only advisories
    // derived from the actual (scenario) weather, so a benign scenario
    // must not pretend to be severe. With no weather data (and no
    // severe derived advisory) the HIGH count is 0 and the demo banner
    // string never appears.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"low"}' },
      pluginKeyAvailability: {
        computeStatus: function () { return { available: false, demo: true, keyName: 'OPENWEATHER_API_KEY' }; }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const high = slot._textByFingerprint['data-bind="ov-insight-high"'] || '';
    const sub = slot._textByFingerprint['data-bind="ov-insight-sub"'] || '';
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(high.indexOf('0 HIGH') !== -1,
      'no fabricated red advisory without severe conditions (got "' + high + '")');
    t.assert(/[1-9]/.test(sub), 'demo mode still raises derived advisories (got "' + sub + '")');
    t.assert(list.indexOf('Severe weather watch (demo)') === -1,
      'demo banner string is gone from the advice list');
  });

  await tester.group('severe hazards: card shows the review CTA that opens the hazard dialog', (t) => {
    // User request: when serious (high-severity) advisories exist, the
    // card carries the same review button the hero footer CTA does — it
    // routes to window.atReviewHazards (the shared warnings-list +
    // confirm-forecast dialog), so review is reachable where warnings are
    // listed.
    const reviewCalls = [];
    // Real high-severity scenario (gale-force wind ≥ 40 km/h → 🚩 advisory).
    // The fabricated demo red advisory is gone, so a high item must come
    // from the weather itself.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"low"}' },
      weatherService: {
        getWeatherData: function () {
          return { current: { wind: 45, temp: 18, rain: 5, condition: 'Windy' } };
        }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.atReviewHazards = function () { reviewCalls.push('atReviewHazards'); };
    const slot = buildMockSlot({ withEvents: true });
    sb.sandbox.window.mountInsightsWidget(slot);
    t.assert(slot._innerHTML.indexOf('ov-review-row') !== -1 && slot._innerHTML.indexOf('ov-review-hazards-btn') !== -1,
      'card template carries the review CTA row');
    t.assert(typeof slot.__insightsReviewHandler === 'function',
      'review button handler is stored on the slot when high-severity advisories exist');
    slot.__insightsReviewHandler({ stopPropagation: function () {} });
    t.assert(reviewCalls.length === 1,
      'review button click routes to window.atReviewHazards');
    // No high advisories → row hidden (only MED + clear advisories).
    const sb2 = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' },
      weatherService: { getWeatherData: function () { return { current: { wind: 8, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountInsightsWidget(slot2);
    t.assert(slot2.__insightsReviewHandler === null || typeof slot2.__insightsReviewHandler === 'undefined',
      'no review handler wired when no high-severity advisories exist');
  });

  await tester.group('breezy advisory says steady wind + gusts, never a peak as a constant', (t) => {
    // User report: the warning read "🍃 Breezy 21 km/h" beside a weather
    // header stating Wind 8 km/h / Gusts 18 km/h — a peak gust presented as
    // the wind speed, so it read as if 21 km/h blew all day.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test' },
      {
        // The aggregate's `current.wind` is the HAZARD (worst of wind and
        // gust) — exactly what atAggregateWeather hands this derivation.
        current: { wind: 21, temp: 14, rain: 0, feel: 14, uvi: 1 },
        days: [{
          hourly: [
            { time: '08:00', wind: 8, gust: 18, temp: 12, rain: 0 },
            { time: '14:00', wind: 21, gust: 21, temp: 14, rain: 0 }
          ]
        }]
      }
    );
    const breezy = (adv || []).filter(function (a) { return a && a.icon === '🍃'; })[0];
    const title = (breezy && breezy.title) || '';
    t.assert(!!breezy, 'the breezy advisory still fires (got ' + JSON.stringify((adv || []).map(function (a) { return a.title; })) + ')');
    t.assert(title.indexOf('8 km/h wind') !== -1,
      'the title states the sustained wind (got "' + title + '")');
    t.assert(title.indexOf('gusts to 21 km/h') !== -1,
      'the title states the gust separately (got "' + title + '")');
    t.assert(title.indexOf('Breezy 21 km/h') === -1,
      'the peak is never printed as a bare wind speed (got "' + title + '")');

    // No gust anywhere → the plain title stands, with the steady reading as a
    // sentence so the peak still cannot read as a constant.
    const noGust = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test' },
      {
        current: { wind: 21, temp: 14, rain: 0, feel: 14, uvi: 1 },
        days: [{ hourly: [{ time: '08:00', wind: 8, temp: 12, rain: 0 }] }]
      }
    );
    const plain = (noGust || []).filter(function (a) { return a && a.icon === '🍃'; })[0];
    t.assert(!!plain && plain.title.indexOf('Breezy 21 km/h') !== -1,
      'without gust data the title keeps the peak (got "' + (plain && plain.title) + '")');
    t.assert(!!plain && String(plain.sub).indexOf('Steady wind is 8 km/h') !== -1,
      'and the sub states the sustained reading (got "' + (plain && plain.sub) + '")');
  });

  await tester.group('long advisory list renders every item inside a scroll region', (t) => {
    // User request: when the hazard list has too many items the card must
    // not truncate — every advisory renders inside a scrollable region
    // (max-height + overflow-y) with keyboard-accessible region semantics.
    // Weather payload engineered to derive 7 advisories (> 5 threshold).
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' },
      weatherService: {
        getWeatherData: function () {
          return {
            current: { wind: 55, temp: 36, rain: 80, humidity: 85, uvi: 9, feel: 36 },
            days: [{ start: { wind: 50, temp: 34, rain: 70 }, peak: { wind: 55, temp: 36, rain: 80, uvi: 9 }, cold: { wind: 40, temp: 20, rain: 60 } }]
          };
        }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    // Every derived advisory renders — no silent 5-item cap.
    t.assert(list.indexOf('Gale-force winds') !== -1, 'gale advisory renders');
    t.assert(list.indexOf('Extreme heat') !== -1, 'extreme heat advisory renders');
    t.assert(list.indexOf('High rain probability') !== -1, 'high rain advisory renders');
    t.assert(list.indexOf('High humidity') !== -1, 'high humidity advisory renders');
    t.assert(list.indexOf('Extreme UV index') !== -1, 'extreme UV advisory renders');
    // Scroll region applied on the list node.
    const listNode = slot.querySelector('#ov-advice-list');
    t.assert(!!listNode && String(listNode.className || '').indexOf('ov-advice-list--scroll') !== -1,
      'list carries the scroll class when there are more than 5 advisories (got: ' + (listNode && listNode.className) + ')');
    t.assert(!!listNode && listNode.getAttribute('role') === 'region',
      'scroll list has role=region');
    t.assert(!!listNode && listNode.getAttribute('tabindex') === '0',
      'scroll list is keyboard-focusable (tabindex=0)');
  });

  await tester.group('short advisory list stays a plain list (no scroll region)', (t) => {
    // Few advisories → no scroll class/region semantics; the card renders
    // the plain list exactly as before.
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const listNode = slot.querySelector('#ov-advice-list');
    t.assert(!!listNode && String(listNode.className || '').indexOf('ov-advice-list--scroll') === -1,
      'short list does NOT carry the scroll class');
    t.assert(!!listNode && listNode.getAttribute('role') !== 'region',
      'short list has no region role');
  });

  await tester.group('weather plugin OFF: no weather-derived advisories surface', (t) => {
    // User request: with the weather plugin disabled, the card must not
    // show weather-derived advisories (freezing/heat/gale from the
    // forecast or demo scenario) — fetchWeatherData is gated on
    // plugin_weather, so the card falls back to its non-weather
    // advisories even though the service would return freezing data.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}',
        'plugin_weather': 'false'
      },
      weatherService: {
        getWeatherData: function () {
          return { current: { wind: 45, temp: -3, rain: 5, condition: 'Snow' } };
        }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const sub = slot._textByFingerprint['data-bind="ov-insight-sub"'] || '';
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    const all = sub + ' ' + list;
    t.assert(all.indexOf('Freezing') === -1 && all.indexOf('Gale') === -1,
      'no weather-derived Freezing/Gale advisory when the weather plugin is off');
    t.assert(all.indexOf('-3') === -1, 'no scenario temperature leaks into the advice list');
    t.assert(all.indexOf('Bear') !== -1 || all.indexOf('moon') !== -1 || all.length > 0,
      'card still renders non-weather advisories (lunar/seasonal/gear)');
  });

  await tester.group('celestial plugin OFF: no lunar-derived advisories surface', (t) => {
    // User request (extended gate): moon-phase advisories are celestial-
    // owned — with the celestial plugin disabled the card must not derive
    // moonlight advisories from the phase, even though the computation is
    // available on window.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Test","startDate":"2026-08-14T06:00","intensity":"mod"}',
        'plugin_celestial': 'false'
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.atComputeLunarPhase = function () {
      return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 };
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('Bright moonlight') === -1 && list.indexOf('Dark skies') === -1,
      'no lunar-derived advisory when the celestial plugin is off');
  });

  await tester.group('Starlink passes moved out of the Insights card', (t) => {
    // User request 2026-11: Starlink is an opportunity, not a warning, and it
    // now lives in the Trip Dialer suggestion feed. The card must not render a
    // satellite row even when cached passes exist.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Test","startDate":"2026-08-14T06:00","intensity":"mod"}',
        'plugin_celestial': 'true'
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.StarlinkDataService = {
      getCached: function () {
        return { passes: { passes: [{ timeMs: new Date('2026-08-14T06:19:00').getTime() }] } };
      }
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('Starlink') === -1 && list.indexOf('passes predicted') === -1,
      'no Starlink advisory on the Insights card (got: ' + list.slice(0, 160) + ')');
    t.assert(!/window\.StarlinkDataService/.test(mjsSrc),
      'Insights no longer reads the Starlink service at all');
  });

  await tester.group('demo string feel ("-8°C") still fires cold advisories', (t) => {
    // Providers format feels-like as a string ("-8°C"). Math.round on that
    // string is NaN, which silently dropped every temperature advisory in
    // demo mode. Parse the number so cold advisories render.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Test","intensity":"mod","forecastSource":"live"}'
      },
      weatherService: {
        getWeatherData: function () {
          return { current: { wind: 24, temp: -3, feel: '-8°C', rain: 0, humidity: 85, uvi: 0, condition: 'Snow' } };
        }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('Freezing conditions') !== -1,
      'freezing advisory fires from string feels-like (-8°C) — got: ' + list.slice(0, 120));
    t.assert(list.indexOf('NaN') === -1, 'no NaN leaks into the advice list');
    t.assert(list.indexOf('feels like -8°C') !== -1, 'feels-like value rendered parsed (' + list.slice(0, 120) + ')');
  });

  await tester.group('generic moon tip is advice (low), not a yellow warning', (t) => {
    // "Check moonlight conditions" is a tip — it must be tagged severity
    // 'low' so it never counts as a warning in the review dialog / hero
    // warning counts, while still rendering on the card.
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('Check moonlight conditions') !== -1,
      'moon tip still renders on the card');
    // Direct seam check: the moon tip is tagged low (not med/high), so it
    // would be filtered out by the review dialog's high+med filter.
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive({ origin: 'Test' }, null);
    const moon = adv.find ? adv.find(function (a) { return a.title === 'Check moonlight conditions'; }) : null;
    t.assert(!!moon && moon.severity === 'low',
      'moon tip severity is low (got ' + (moon && moon.severity) + ')');
    const warnings = adv.filter(function (a) { return a.severity === 'high' || a.severity === 'med'; });
    t.assert(warnings.every(function (a) { return a.title !== 'Check moonlight conditions'; }),
      'moon tip excluded from the warning tiers (warnings: ' + warnings.map(function (a) { return a.title; }).join(', ') + ')');
  });

  await tester.group('overdue trip window: stale advisory is a yellow (med) warning and leads the list', (t) => {
    // User report: "Trip planned end passed" rendered as a green (low)
    // advisory. A passed window is a warning the user must act on, so the
    // stale advisory is severity 'med' (amber) AND sorts to the top — it
    // reframes every windowed advisory.
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive({ origin: 'Test' }, { outOfRange: true });
    const stale = adv.find(function (a) { return a.isStale; });
    t.assert(!!stale, 'stale advisory derived for an out-of-range trip window');
    t.assert(!!stale && stale.severity === 'med',
      'stale advisory severity is med/yellow (got ' + (stale && stale.severity) + ')');
    t.assert(adv[0] === stale, 'stale advisory sorts first so it leads the card');
    const warnings = adv.filter(function (a) { return a.severity === 'high' || a.severity === 'med'; });
    t.assert(warnings.indexOf(stale) !== -1, 'stale advisory counts as a warning tier');
  });

  await tester.group('opportunities are advice (low), never yellow warnings', (t) => {
    // The TripOpportunityEngine golden-hour opportunity (icon 🌅) used to be
    // upgraded to severity 'med' by the icon classifier, so the briefing
    // Risks card rendered a BENEFIT as a MED risk chip (user report: "Golden
    // hour light window" flagged as a risk). Opportunities + tactical
    // shifts must stay severity 'low' — advice, never a warning tier.
    const oppSrc = fs.readFileSync(path.join(__dirname, '../../services/TripOpportunityEngine.mjs'), 'utf8');
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(oppSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // Aug 20 → sine-model sunset ≈ 20:15 local; a 19:30 start overlaps.
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test', activity: 'walk', startDate: '2026-08-20T19:30:00', durationDays: 0.3 },
      { current: { temp: 18, rain: 0 } }
    );
    const gh = adv.find ? adv.find(function (a) { return a.title && a.title.indexOf('Golden trail light window') !== -1; }) : null;
    t.assert(!!gh,
      'golden hour opportunity derived (got ' + (adv && adv.map(function (a) { return a.title; }).join(' | ')) + ')');
    t.assert(!!gh && gh.severity === 'low',
      'opportunity severity is low, not med (got ' + (gh && gh.severity) + ')');
    const warnings = adv.filter(function (a) { return a.severity === 'high' || a.severity === 'med'; });
    t.assert(warnings.every(function (a) { return !a.isOpportunity && !a.isTacticalShift; }),
      'no opportunity/tactical-shift counts as a warning tier (warnings: ' + warnings.map(function (a) { return a.title; }).join(', ') + ')');
  });

  await tester.group('proactive opportunities: surfaces prime aerobic window and opportunity badge', (t) => {
    const oppSrc = fs.readFileSync(path.join(__dirname, '../../services/TripOpportunityEngine.mjs'), 'utf8');
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","activity":"run"}' },
      weatherService: {
        getWeatherData: function() {
          return { current: { temp: 8, feel: 8, wind: 10, rain: 0 } };
        }
      }
    });
    vm.runInContext(stripEsm(oppSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('Peak aerobic performance window') !== -1, 'prime aerobic opportunity rendered');
    t.assert(list.indexOf('Prime Conditions') !== -1, 'opportunity badge rendered');
  });

  await tester.group('proactive opportunities: best-window label renders from hourly slots', (t) => {
    const oppSrc = fs.readFileSync(path.join(__dirname, '../../services/TripOpportunityEngine.mjs'), 'utf8');
    // Local-midnight dt so the resolved hours are TZ-agnostic.
    const dayBase = new Date(2026, 7, 20, 0, 0, 0).getTime();
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","activity":"run","startDate":"2026-08-20T06:00:00","durationDays":0.5}' },
      weatherService: {
        getWeatherData: function() {
          return {
            current: { temp: 8, feel: 8, wind: 10, rain: 0 },
            days: [{
              dt: Math.floor(dayBase / 1000),
              hourly: [
                { dt: (dayBase + 6 * 3600000) / 1000, slot: { temp: 6, wind: 5, rain: 0 } },
                { dt: (dayBase + 7 * 3600000) / 1000, slot: { temp: 8, wind: 6, rain: 0 } },
                { dt: (dayBase + 8 * 3600000) / 1000, slot: { temp: 10, wind: 6, rain: 0 } },
                { dt: (dayBase + 9 * 3600000) / 1000, slot: { temp: 12, wind: 8, rain: 0 } },
                { dt: (dayBase + 10 * 3600000) / 1000, slot: { temp: 27, wind: 5, rain: 0 } },
                { dt: (dayBase + 11 * 3600000) / 1000, slot: { temp: 28, wind: 5, rain: 0 } }
              ]
            }]
          };
        }
      }
    });
    vm.runInContext(stripEsm(oppSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    t.assert(list.indexOf('🕗 06:00 – 09:00') !== -1, 'best-window label rendered (🕗 06:00 – 09:00)');
  });

  await tester.group('poor pitch conditions advisory: fires on the worst camp-hour night with weather + moon', (t) => {
    // User request: "the trip insight or trip score should be aware if pitch
    // conditions are poor". The insight must grade each windowed day's
    // CAMP-HOUR slot (sunset + 30') with the shared pitch scorer — wind,
    // rain, temperature AND moon illumination all count — and warn on the
    // worst night with the driving factors listed.
    const at = function (h) { return new Date(2026, 7, 20, h, 0, 0).getTime() / 1000; };
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","startDate":"2026-08-20T08:00"}' } });
    sb.sandbox.window.atComputeLunarPhase = function () { return { phaseName: 'Full Moon', illumination: 90 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test', startDate: '2026-08-20T08:00' },
      {
        current: { wind: 8, temp: 20, rain: 5 },
        days: [{
          sunset: '20:00',
          hourly: [
            { dt: at(19), slot: { temp: 20, wind: 8, rain: 5 } },
            { dt: at(20), slot: { temp: 3, wind: 40, rain: 60 } },
            { dt: at(21), slot: { temp: 2, wind: 42, rain: 62 } }
          ]
        }]
      }
    );
    const pitch = adv.find ? adv.find(function (a) { return a.title && a.title.indexOf('Poor pitch conditions') !== -1; }) : null;
    t.assert(!!pitch, 'poor-pitch advisory derived (got ' + (adv && adv.map(function (a) { return a.title; }).join(' | ')) + ')');
    // wind 40 → −30, rain 60 → −20, moon 90 → −12, temp 3 → −8 ⇒ 30/100
    t.assert(!!pitch && pitch.title.indexOf('30/100') !== -1,
      'worst-night score 30/100 (got ' + (pitch && pitch.title) + ')');
    t.assert(!!pitch && pitch.severity === 'high',
      'score < 45 ⇒ high severity (got ' + (pitch && pitch.severity) + ')');
    t.assert(!!pitch && pitch.sub.indexOf('wind 40 km/h') !== -1 &&
             pitch.sub.indexOf('rain 60%') !== -1 &&
             pitch.sub.indexOf('bright moon 90%') !== -1 &&
             pitch.sub.indexOf('cold 3°C') !== -1,
      'sub lists the driving factors incl. moon (got ' + (pitch && pitch.sub) + ')');
  });

  await tester.group('pitch advisory: hot afternoon peak never dings a cool camp-hour night', (t) => {
    // Same class of fix as the pitch surfaces: the insight must grade the
    // camp-hour slot, so a 38° peak with a cool 18° evening produces NO
    // poor-pitch warning (heat is not double-counted).
    const at = function (h) { return new Date(2026, 7, 20, h, 0, 0).getTime() / 1000; };
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","startDate":"2026-08-20T08:00"}' } });
    sb.sandbox.window.atComputeLunarPhase = function () { return { phaseName: 'New Moon', illumination: 5 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test', startDate: '2026-08-20T08:00' },
      {
        current: { wind: 8, temp: 38, rain: 5 },
        days: [{
          sunset: '20:00',
          hourly: [
            { dt: at(14), slot: { temp: 38, wind: 8, rain: 5 } },
            { dt: at(20), slot: { temp: 18, wind: 8, rain: 5 } }
          ]
        }]
      }
    );
    const pitch = adv.find ? adv.find(function (a) { return a.title && a.title.indexOf('Poor pitch conditions') !== -1; }) : null;
    t.assert(!pitch,
      'no poor-pitch advisory when the camp-hour night is cool (got ' + (adv && adv.map(function (a) { return a.title; }).join(' | ')) + ')');
  });

  await tester.group('pitch advisory: gated off with the pitch plugin disabled', (t) => {
    // Same gate as the trip-score blend: pitch plugin off ⇒ neither the
    // score blend nor the insight warns about campsite quality.
    const at = function (h) { return new Date(2026, 7, 20, h, 0, 0).getTime() / 1000; };
    const sb = buildSandbox({ storage: { 'plugin_pitch': 'false', 'td_shell_designer_draft': '{"origin":"Test"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test' },
      {
        current: { wind: 8, temp: 20, rain: 5 },
        days: [{
          sunset: '20:00',
          hourly: [{ dt: at(20), slot: { temp: 2, wind: 45, rain: 70 } }]
        }]
      }
    );
    const pitch = adv.find ? adv.find(function (a) { return a.title && a.title.indexOf('Poor pitch conditions') !== -1; }) : null;
    t.assert(!pitch,
      'pitch plugin off ⇒ no poor-pitch advisory (got ' + (adv && adv.map(function (a) { return a.title; }).join(' | ')) + ')');
  });

  await tester.group('rain row carries a date/time badge even when no hour BEATS the current %', (t) => {
    // User report: the hazards-review dialog showed the cold row with its
    // 🕐 date/time chip and the rain row without one. The current reading was
    // also the window's worst, so no hour ever "exceeded" it and the peak
    // moment stayed null. An hour that MATCHES the reading is the same
    // condition with a clock — adopt it (the cold row's own rule).
    const AT_MS = new Date(2026, 10, 26, 22, 9, 0).getTime();
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test"}' } });
    sb.sandbox.window.WeatherHazards = {
      resolveSlotWhen: function () { return AT_MS; },
      dateKeyOfDate: function () { return '2026-11-26'; },
      relationForTime: function () { return 'in'; },
      tripWindowFromDraft: function () { return null; },
      hazardTimeLabel: function (h) { return (h && h.whenMs === AT_MS) ? 'Thu Nov 26 22:09' : ''; }
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive({ origin: 'Test' }, {
      current: { wind: 5, temp: 12, rain: 75, feel: 12, uvi: 1 },
      days: [{
        dt: new Date(2026, 10, 26).getTime() / 1000,
        hourly: [{ time: '22:09', slot: { temp: 12, rain: 75, wind: 5 } }]
      }]
    });
    const rainRow = adv.find ? adv.find(function (a) { return a.title && a.title.indexOf('High rain probability 75%') !== -1; }) : null;
    t.assert(!!rainRow, 'rain advisory derived');
    t.assert(!!rainRow && rainRow.whenMs === AT_MS,
      'the row knows WHEN the rain peaks (got ' + (rainRow && rainRow.whenMs) + ')');
  });

  await tester.group('out-of-window hazards: ONE card per kind, titled with its TIME', (t) => {
    // User report: nine stacked cards reading "🌧️ Later today: Heavy rain up to
    // 86%" / "77%" / "61%" … — no time anywhere, and one card per hourly slot.
    // Two defects: the copy omits WHEN, and the per-slot push defeated the
    // title dedupe (it keys on the title, and the title carried the number).
    const DKEY = '2026-08-23';
    const hours = [];
    for (let h = 6; h <= 23; h++) {
      const hh = (h < 10 ? '0' + h : String(h)) + ':00';
      hours.push({ time: hh, wind: h >= 18 ? 52 : 6, rain: h >= 15 ? [86, 77, 61, 68, 65, 74, 100, 94, 78][h - 15] : 0, temp: 12, uvi: 0 });
    }
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"mod"}' },
      weatherService: {
        getWeatherData: function() {
          return {
            current: { wind: 4, temp: 14, rain: 0, feel: 14, uvi: 0 },
            days: [{ dt: new Date(DKEY + 'T00:00:00').getTime() / 1000, start: { wind: 4, temp: 12, rain: 0 }, peak: { wind: 6, temp: 16, rain: 0 }, cold: { wind: 4, temp: 9, rain: 0 }, hourly: hours }]
          };
        }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // A 09:00–13:00 window: every hour from 15:00 on is "after" the trip.
    sb.sandbox.window.mountInsightsWidget(slot, { draft: { origin: 'Test', startDate: DKEY + 'T09:00', durationDays: 0.17 } });
    const list = slot._textByFingerprint['#ov-advice-list'] || '';
    const rainCards = list.split('Heavy rain up to').length - 1;
    t.assert(rainCards === 1,
      'nine out-of-window rain hours collapse to ONE card (got ' + rainCards + ': ' + list.slice(0, 200) + ')');
    t.assert(list.indexOf('Heavy rain up to 100%') !== -1,
      'the card carries the WORST out-of-window hour (100%), not the first (86%)');
    t.assert(/Heavy rain up to 100% at [A-Z][a-z]{2} Aug 23 \d\d:\d\d/.test(list),
      'the title states the DAY AND CLOCK of the peak, formatted by the hazards owner (got: ' + list.slice(0, 200) + ')');
    t.assert(list.indexOf('Later today') === -1,
      'the "Later today" claim is gone — it named no time and could name the wrong day');
  });

  await tester.group('rain advisory states WHEN the peak lands', (t) => {
    // User report: the hazards dialog listed "March 2026 · HIGH · High rain
    // probability 84%" with no time — the row said what and how bad, never
    // when. The advisory now carries the in-window peak's moment as `whenMs`
    // (resolved through the hazards owner, same clock the dialog prints), so a
    // row can never quote a rain peak without its hour.
    const at = function (h) { return new Date(2026, 7, 20, h, 0, 0).getTime(); };
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","startDate":"2026-08-20T08:00","durationDays":0.5}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test', startDate: '2026-08-20T08:00', durationDays: 0.5 },
      {
        current: { wind: 8, temp: 20, rain: 5 },
        days: [{
          dt: at(0) / 1000,
          start: { temp: 14, wind: 8, rain: 5 },
          peak: { temp: 24, wind: 10, rain: 20 },
          cold: { temp: 9, wind: 6, rain: 0 },
          hourly: [
            { dt: at(9) / 1000, slot: { temp: 18, wind: 8, rain: 10 } },
            { dt: at(14) / 1000, slot: { temp: 24, wind: 10, rain: 88 } },
            { dt: at(15) / 1000, slot: { temp: 23, wind: 9, rain: 30 } }
          ]
        }]
      }
    );
    const rainAdv = adv.find ? adv.find(function (a) { return a.title && a.title.indexOf('High rain probability') === 0; }) : null;
    t.assert(!!rainAdv, 'high-rain advisory derived (got ' + (adv && adv.map(function (a) { return a.title; }).join(' | ')) + ')');
    t.assert(!!rainAdv && rainAdv.whenMs === at(14),
      'advisory carries the 14:00 peak as whenMs (got ' + (rainAdv && rainAdv.whenMs) + ' vs ' + at(14) + ')');
    t.assert(!!rainAdv && rainAdv.title.indexOf('88%') !== -1, 'the title still quotes the peak percentage');
  });

  await tester.group('temperature advisories state WHEN the peak lands', (t) => {
    // User request 2026-11-23: the hazards dialog listed the cold row as
    // "HIGH · Cold temperatures — feels like 5°C" with no time, while other
    // rows carried a 🕐 date/time badge. A temperature advisory names a
    // condition, and the review row has to answer "what" AND "when" — so it
    // carries the moment its reading lands as `whenMs`, resolved through the
    // hazards owner (the same clock the dialog prints). Wind and rain did this
    // already; the temperature family was the gap.
    const at = function (h) { return new Date(2026, 7, 20, h, 0, 0).getTime(); };
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","startDate":"2026-08-20T08:00","durationDays":1}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const adv = sb.sandbox.window.InsightsWidgetAdvisories.derive(
      { origin: 'Test', startDate: '2026-08-20T08:00', durationDays: 1 },
      {
        current: { wind: 6, temp: 14, rain: 0 },
        // The extremes come from HOURLY slots (the case a real payload states),
        // because that is the shape that knows a clock time: a day-level
        // `cold`/`peak` aggregate names a value without an hour, and an
        // unresolved time is left empty rather than invented.
        days: [{
          dt: at(0) / 1000,
          start: { temp: 12, wind: 6, rain: 0 },
          peak: { temp: 34, wind: 8, rain: 0 },
          hourly: [
            { dt: at(8) / 1000, slot: { temp: 12, wind: 6, rain: 0 } },
            { dt: at(16) / 1000, slot: { temp: 34, wind: 8, rain: 0 } },
            { dt: at(21) / 1000, slot: { temp: 4, wind: 4, rain: 0 } }
          ]
        }]
      }
    );
    const byTitle = function (prefix) {
      return (adv || []).filter(function (a) { return a && a.title && a.title.indexOf(prefix) === 0; })[0] || null;
    };
    const coldAdv = byTitle('Cold temperatures') || byTitle('Near-freezing') || byTitle('Freezing conditions');
    t.assert(!!coldAdv, 'a cold advisory derives (got ' + (adv && adv.map(function (a) { return a.title; }).join(' | ')) + ')');
    t.assert(!!coldAdv && coldAdv.whenMs === at(21),
      'the cold advisory carries the 21:00 low as whenMs (got ' + (coldAdv && coldAdv.whenMs)
        + ' vs ' + at(21) + ')');
    const heatAdv = byTitle('High temperatures') || byTitle('Extreme heat');
    t.assert(!!heatAdv && heatAdv.whenMs === at(16),
      'and the heat advisory carries its own 16:00 peak (got ' + (heatAdv && heatAdv.whenMs)
        + ' vs ' + at(16) + ')');
    t.assert(!adv.some(function (a) { return a && a.whenMs === 0; }),
      'no advisory claims the epoch as its moment (an unresolved time stays null)');
  });

  await tester.group('a cold row states the air temperature beside the real feel', (t) => {
    // User report: the hazards review read "Cold temperatures — feels like
    // 4°C" with no way to tell whether 4 was the air or the feel, and the
    // number was never the Trip Dialed Real Feel the dialer shows. The row now
    // states BOTH, and labels the feel for what it actually is: the engine's
    // real feel when the payload carries `effectiveC`, the provider's
    // feels-like when it does not.
    const at = function (h) { return new Date(2026, 7, 20, h, 0, 0).getTime(); };
    function derive(wData) {
      const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","startDate":"2026-08-20T08:00","durationDays":1}' } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox.window.InsightsWidgetAdvisories.derive(
        { origin: 'Test', startDate: '2026-08-20T08:00', durationDays: 1 }, wData);
    }
    const coldOf = function (adv) {
      return (adv || []).filter(function (a) {
        return a && /^(Cold temperatures|Freezing conditions)/.test(String(a.title || ''));
      })[0] || null;
    };

    const withReal = coldOf(derive({
      current: { wind: 6, temp: 6, feel: 5, rain: 0 },
      days: [{
        dt: at(0) / 1000,
        cold: { temp: 4, wind: 4, effectiveC: 1 },
        hourly: [{ dt: at(21) / 1000, slot: { temp: 4, wind: 4, rain: 0, effectiveC: 1 } }]
      }]
    }));
    t.assert(!!withReal, 'precondition: a cold advisory derives');
    t.assert(!!withReal && withReal.title === 'Cold temperatures — 4°C, real feel 1°C',
      'the row names the air low AND the Trip Dialed Real Feel (got "' + (withReal && withReal.title) + '")');

    const withFeels = coldOf(derive({
      current: { wind: 6, temp: 7, feel: 3, rain: 0 },
      days: [{ dt: at(0) / 1000, cold: { temp: 4, wind: 4 } }]
    }));
    t.assert(!!withFeels && withFeels.title === 'Cold temperatures — 4°C, feels like 3°C',
      'without `effectiveC` the provider reading is still shown, under its own label (got "' + (withFeels && withFeels.title) + '")');

    const airLed = coldOf(derive({
      current: { wind: 6, temp: 5, feel: 8, rain: 0 },
      days: [{ dt: at(0) / 1000, cold: { temp: 4, wind: 4 } }]
    }));
    t.assert(!!airLed && airLed.title === 'Cold temperatures — 4°C',
      'a feel WARMER than the air low is not advertised under a cold warning (got "' + (airLed && airLed.title) + '")');

    const freezing = coldOf(derive({
      current: { wind: 6, temp: -1, feel: -4, rain: 0 },
      days: [{ dt: at(0) / 1000, cold: { temp: -2, wind: 4, effectiveC: -6 } }]
    }));
    t.assert(!!freezing && freezing.title === 'Freezing conditions — -2°C, real feel -6°C',
      'the freezing row pairs its readings the same way (got "' + (freezing && freezing.title) + '")');

    // A sub-day trip reads the SAME in-window hours the banner and Trip rules
    // read. A whole-day cold row outside 08:30–10:30 must not lend its low or
    // Real Feel to the hazard title (user report: banner 1°, rules 4°, hazard 3°).
    const subDraft = { origin: 'Test', startDate: '2026-08-20T08:30', durationDays: 1, durationHours: 2 };
    const subSb = buildSandbox({ storage: { 'td_shell_designer_draft': JSON.stringify(subDraft) } });
    vm.runInContext(stripEsm(mjsSrc), subSb.sandbox);
    const subCold = coldOf(subSb.sandbox.window.InsightsWidgetAdvisories.derive(subDraft, {
      current: { wind: 6, temp: 6, feel: 5, rain: 0 },
      days: [{
        dt: at(0) / 1000,
        actualLow: 1,
        cold: { temp: 2, wind: 4, effectiveC: 0 },
        hourly: [
          { dt: at(9) / 1000, slot: { temp: 6, wind: 4, rain: 0, effectiveC: 4, effectiveMeta: { band: 'cold' } } },
          { dt: at(10) / 1000, slot: { temp: 7, wind: 4, rain: 0, effectiveC: 5 } },
        ],
      }],
    }));
    t.assert(!!subCold && subCold.title === 'Cold temperatures — 6°C, real feel 4°C',
      'the hazard row uses the trip window\'s own cold hour and its Real Feel (got "'
        + (subCold && subCold.title) + '")');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountInsightsWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
