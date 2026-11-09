/**
 * InsightsFullWidget.tests.js — Smart Insights inspector panel tests.
 *
 * Run:    node src/views/widgets/InsightsFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'InsightsFullWidget.mjs'), 'utf8');
// D18 (audit PR-SEP-11): the pitch scorers moved to insightsPitchScoring.mjs,
// shared with InsightsWidget. stripEsm drops that import, so the REAL module is
// run in the same context — the same shape as the effort-grade bridge below.
const pitchSrc = fs.readFileSync(path.join(WIDGET_DIR, 'insightsPitchScoring.mjs'), 'utf8');
function installPitchScoring(sb) {
  vm.runInContext(stripEsm(pitchSrc), sb);
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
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
      return null;
    },
    _mkNode(fp, initHidden) {
      const self = this;
      if (!self._nodesByFp) self._nodesByFp = {};
      if (self._nodesByFp[fp]) return self._nodesByFp[fp];
      const node = {
        _text: self._textByFingerprint[fp] || '',
        hidden: !!initHidden,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        getAttribute: function() { return null; },
        setAttribute: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
      };
      self._nodesByFp[fp] = node;
      return node;
    },
  };
  return slot;
}

function buildDemoSlot() {
  // Extends buildMockSlot so insertAdjacentHTML('beforebegin', html) records
  // the banner into the slot HTML (mirrors the real DOM banner insertion).
  const slot = buildMockSlot();
  const origMk = slot._mkNode.bind(slot);
  slot._mkNode = function(fp) {
    const node = origMk(fp);
    if (fp.indexOf('at-insp-insights-list') !== -1) {
      node.parentNode = slot;
      node.insertAdjacentHTML = function(pos, html) {
        if (pos === 'beforebegin') slot._innerHTML = String(html) + slot._innerHTML;
      };
    }
    return node;
  };
  return slot;
}

// The opportunity engine reads the trip's effort grade from the shared service
// (src/services/EffortGrade.mjs) and stripEsm drops its import (the vm has no
// module loader), so the sandbox installs the REAL module and re-creates the
// named binding from it. An undefined `effortGrade` throws inside the engine's
// guards and silently derives no opportunities — the panel then has nothing to
// mirror the compact card with.
// The shared plugin-enabled owner (js/plugin-enabled.mjs). stripEsm drops the
// widget's import, so the REAL module is installed here exactly as the pitch
// scorers and the hazards owner are — a missing bridge would leave
// `isPluginEnabled` undefined in the vm and every celestial/weather gate would
// throw instead of answering, i.e. the harness would be wrong about the app.
const pluginEnabledSrc = fs.readFileSync(path.join(__dirname, '../../../js/plugin-enabled.mjs'), 'utf8');
function installPluginEnabled(sb) {
  vm.runInContext(stripEsm(pluginEnabledSrc), sb);
}
const effortGradeSrc = fs.readFileSync(path.join(__dirname, '../../services/EffortGrade.mjs'), 'utf8');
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

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    atDeriveAdvisories: opts.atDeriveAdvisories || function() { return []; },
    __tdWeatherService: opts.weatherService || null,
    PluginKeyAvailability: opts.pluginKeyAvailability || null,
    atTripRangeLabel: opts.atTripRangeLabel,
    globalOpenPreferencesModal: opts.globalOpenPreferencesModal || function() {},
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
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  installEffortGrade(sb);
  installPluginEnabled(sb);
  installPitchScoring(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('InsightsFullWidget.mjs: static source check', (t) => {
    // D18 replaced "no imports" with "imports ONLY the one owner" — the widget
    // was already a real ES module, so the old assertion was a snapshot of this
    // file rather than a constraint, and it is what let the scorers be copied.
    const imports = [...mjsSrc.matchAll(/^\s*import\s+\{([^}]*)\}\s+from\s+'([^']+)'/gm)];
    // Two deliberate imports: the shared pitch scorers, and GearPackCore (the one
    // owner of "does this trip bring a pet", which gates the processionary
    // advisory in this file's fallback seasonal block).
    t.assert(imports.length === 2, 'exactly two imports (scorers + trip party); found ' + imports.length);
    const importPaths = imports.map((x) => x[2]).sort();
    t.assert(importPaths[0] === '/js/widgets/GearPackCore.mjs'
      && importPaths[1] === '/js/widgets/insightsPitchScoring.mjs',
      'the imports are the two shared owners, got ' + JSON.stringify(importPaths));
    t.assert(/window\.mountInsightsFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.__tdDesignerDraftKey \|\| window\.AT_DRAFT_KEY \|\| 'td_shell_designer_draft'/.test(mjsSrc),
      'draft key resolves through the canonical override (__tdDesignerDraftKey / AT_DRAFT_KEY)');
    t.assert(/window\.unmountInsightsFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('InsightsFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot);
    t.assert(slot._innerHTML.indexOf('Trip Insights &amp; Warnings') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('at-insp-panel') !== -1, 'renders panel');
  });

  await tester.group('mount populates advisories from real deriveAdvisories', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot);
    // The widget derives advisories internally (window.atDeriveAdvisories is
    // only a legacy stub). With no weather data the seasonal advisory (tick
    // season in summer) still yields a non-empty list, written to
    // #at-insp-insights-list.innerHTML.
    const listHtml = slot._textByFingerprint['#at-insp-insights-list'] || '';
    t.assert(listHtml.length > 0, 'advisory list populated when no weather data');
    // SEASON-INDEPENDENT: the tick row is derived Mar–Oct and the hunting row
    // Oct–Feb, so asserting only those two made this suite report the calendar
    // — it failed for eleven months of the year. The moonlight tip is derived
    // from MISSING lunar data, so it is present in every month, and the
    // seasonal rows stay as alternatives so they are still pinned when active.
    t.assert(/Tick season|No active warnings|Hunting season|moonlight/i.test(listHtml),
      'advisory content rendered (got ' + String(listHtml).slice(0, 200) + ')');
    // User request: the count row includes the green (low) advisories too.
    // The moonlight tip is advice-only (low) when lunar data is missing.
    const low = slot._textByFingerprint['data-bind="at-insp-low-count"'] || '';
    t.assert(/[1-9]\d* LOW/.test(low),
      'low count includes a numeric LOW label (got "' + low + '")');
    t.assert(slot.querySelector('[data-bind="at-insp-low-count"]') !== null,
      'green low-count span exists in the summary row');
  });

  await tester.group('demo/API-key strategy: missing key inserts banner + CTA', (t) => {
    const sb = buildSandbox({
      pluginKeyAvailability: { computeStatus: function() { return { available: false }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildDemoSlot();
    sb.sandbox.window.mountInsightsFull(slot);
    t.assert(slot._innerHTML.indexOf('data-wf-demo-action="apikeys"') !== -1,
      'Add API key CTA banner inserted when weather key missing');
    t.assert(slot._innerHTML.indexOf('Add API key') !== -1, 'CTA label rendered');
  });

  await tester.group('trip-window badge: shows the start→end range, hidden without a start date', (t) => {
    // User request: the panel carries the trip range as a badge — same
    // range the advisories + score cover (start → start + duration).
    const draft = { origin: 'Yosemite', lat: 37.8, lon: -119.5, startDate: '2026-08-23T10:00', durationDays: 3 };
    const sb = buildSandbox({
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; } },
      atTripRangeLabel: function() { return 'Aug 23 – Aug 25'; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const chip = slot.querySelector('#at-insp-insights-range');
    t.assert(chip && chip.hidden === false, 'range badge revealed when the draft has a start date');
    t.assert(slot._textByFingerprint['#at-insp-insights-range'] === '\uD83D\uDDD3\uFE0F Aug 23 – Aug 25',
      'range badge carries the trip window label (got ' + slot._textByFingerprint['#at-insp-insights-range'] + ')');
    // No start date → no range → badge stays hidden.
    const sb2 = buildSandbox({
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountInsightsFull(slot2, { draft: { origin: 'Yosemite', lat: 37.8, lon: -119.5, durationDays: 3 } });
    const chip2 = slot2.querySelector('#at-insp-insights-range');
    t.assert(chip2 && chip2.hidden === true, 'range badge hidden when the draft has no start date');
  });

  await tester.group('valuation badge: panel head carries the 5-level trip valuation (no data-quality text)', (t) => {
    // User request: the old "LIVE Data" badge stays gone, but the panel
    // head now shows the same 5-level valuation as the compact card
    // (excellent / good / ok / careful / avoid) derived from the advisory
    // severity profile.
    const draft = { origin: 'Yosemite', lat: 37.8, lon: -119.5 };
    const sb = buildSandbox({
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const badgeText = slot._textByFingerprint['#at-insp-insights-badge'] || '';
    t.assert(['Excellent', 'Good', 'OK', 'Careful', 'Avoid'].indexOf(badgeText) !== -1,
      'badge reads a 5-level valuation word (got "' + badgeText + '")');
    t.assert(badgeText !== 'Live data' && badgeText !== 'Demo data',
      'data-quality labels are gone from the badge (got "' + badgeText + '")');
    t.assert(slot._innerHTML.indexOf('Live data') === -1 && slot._innerHTML.indexOf('Demo data') === -1,
      'no data-quality badge text remains in the panel');
  });

  await tester.group('parity: full panel shows the SAME advisories as the compact widget (extended)', (t) => {
    // User request: the right-panel version must not drift from the card.
    // Load the canonical seam (TripOpportunityEngine + InsightsWidget),
    // then mount the full panel and verify the same opportunity — badge,
    // title, and best-window chip — renders in the extended list.
    const widgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'InsightsWidget.mjs'), 'utf8');
    const oppSrc = fs.readFileSync(path.join(__dirname, '../../services/TripOpportunityEngine.mjs'), 'utf8');
    const dayBase = new Date(2026, 7, 20, 0, 0, 0).getTime(); // local midnight (TZ-agnostic)
    const draft = { origin: 'Yosemite', activity: 'run', startDate: '2026-08-20T06:00:00', durationDays: 0.5 };
    const sb = buildSandbox({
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
    // InsightsWidget's TEMPLATE builds through BaseWidget chrome at load.
    sb.sandbox.window.BaseWidget = {
      header: function(icon, title, badge, o) {
        return '<div class="w-head">' + (icon || '') + '<span>' + title + '</span>' +
          (o && o.metaHtml ? o.metaHtml : '') + '</div>';
      },
      container: function(inner, cls) { return '<div class="widget ' + (cls || '') + '">' + inner + '</div>'; },
    };
    vm.runInContext(stripEsm(oppSrc), sb.sandbox);
    vm.runInContext(stripEsm(widgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const list = slot._textByFingerprint['#at-insp-insights-list'] || '';
    t.assert(list.indexOf('Peak aerobic performance window') !== -1,
      'same prime opportunity title as the compact card');
    t.assert(list.indexOf('Prime Conditions') !== -1, 'same opportunity badge as the compact card');
    t.assert(list.indexOf('🕗 06:00 – 09:00') !== -1, 'best-window chip rendered (🕗 06:00 – 09:00)');
    t.assert(list.indexOf('Prime Conditions') < list.indexOf('Peak aerobic'),
      'badge chip renders before the title, like the compact card');
  });

  await tester.group('demo string feel ("-8°C") still fires cold advisories', (t) => {
    // Providers format feels-like as a string ("-8°C"). Math.round on that
    // string is NaN, which silently dropped every temperature advisory in
    // demo mode. Parse the number so the panel shows the same advisories
    // as the compact card.
    const draft = { origin: 'Yosemite', lat: 37.8, lon: -119.5 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      weatherService: {
        getWeatherData: function () {
          return { current: { wind: 24, temp: -3, feel: '-8°C', rain: 0, humidity: 85, uvi: 0, condition: 'Snow' } };
        }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const listHtml = slot._textByFingerprint['#at-insp-insights-list'] || '';
    t.assert(listHtml.indexOf('Freezing conditions') !== -1,
      'freezing advisory fires from string feels-like (-8°C) — got: ' + listHtml.slice(0, 120));
    t.assert(listHtml.indexOf('NaN') === -1, 'no NaN leaks into the advisory list');
  });

  await tester.group('celestial plugin OFF: no lunar advisory in full panel', (t) => {
    // Mirrors the compact card gate: moon advisories are celestial-owned.
    const draft = { origin: 'Yosemite', lat: 37.8, lon: -119.5, startDate: '2026-08-14T06:00' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      storage: { 'plugin_celestial': 'false' }
    });
    sb.sandbox.window.atComputeLunarPhase = function () {
      return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const listHtml = slot._textByFingerprint['#at-insp-insights-list'] || '';
    t.assert(listHtml.indexOf('Bright moonlight') === -1 && listHtml.indexOf('Dark skies') === -1,
      'no lunar-derived advisory when the celestial plugin is off');
  });

  await tester.group('weather plugin OFF: no weather-derived advisory in full panel', (t) => {
    // Mirrors the compact card gate: weather advisories are plugin-owned.
    const draft = { origin: 'Yosemite', lat: 37.8, lon: -119.5 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      storage: { 'plugin_weather': 'false' },
      weatherService: {
        getWeatherData: function () {
          return { current: { wind: 45, temp: -3, feel: '-10°C', rain: 5, condition: 'Snow' } };
        }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const listHtml = slot._textByFingerprint['#at-insp-insights-list'] || '';
    t.assert(listHtml.indexOf('Freezing conditions') === -1 && listHtml.indexOf('Gale-force') === -1,
      'no weather-derived advisory when the weather plugin is off');
  });

  await tester.group('standalone fallback: poor-pitch advisory mirrors the compact widget', (t) => {
    // Without the InsightsWidget seam loaded, the full panel's local
    // fallback must still surface the poor-pitch advisory (same gate,
    // same camp-hour worst-night math, same i18n keys).
    const at = function (h) { return new Date(2026, 7, 20, h, 0, 0).getTime() / 1000; };
    const draft = { origin: 'Yosemite', startDate: '2026-08-20T08:00' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      weatherService: {
        getWeatherData: function() {
          return {
            current: { wind: 8, temp: 20, rain: 5 },
            days: [{
              sunset: '20:00',
              hourly: [{ dt: at(20), slot: { temp: 2, wind: 45, rain: 70 } }]
            }]
          };
        }
      }
    });
    sb.sandbox.window.atComputeLunarPhase = function () { return { phaseName: 'New Moon', illumination: 5 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const listHtml = slot._textByFingerprint['#at-insp-insights-list'] || '';
    t.assert(listHtml.indexOf('Poor pitch conditions') !== -1,
      'fallback renders the poor-pitch advisory');
    t.assert(/Poor pitch conditions.*\/100/.test(listHtml),
      'advisory carries the score');
    t.assert(listHtml.indexOf('wind 45 km/h') !== -1 && listHtml.indexOf('rain 70%') !== -1,
      'advisory lists the driving factors');
  });

  await tester.group('out-of-window advisories: separator + excluded from HIGH/MED/LOW counts', (t) => {
    // User report: advisories fired BEFORE/AFTER the trip window appeared
    // as equal partners (5 × "Heavy rain … informational" cards pushing
    // MED to 8) and inflated the trip's warning counts. They now render
    // below a separator, muted, and count as zero trip warnings.
    const draft = { origin: 'Yosemite', lat: 37.8, lon: -119.5 };
    const sb = buildSandbox({
      weatherService: {
        getWeatherData: function() {
          return {
            current: { wind: 25, temp: 10, rain: 65 },
            days: [{
              hourly: [
                { dt: 0, slot: { temp: 10, wind: 30, rain: 65 } },
                { dt: 0, slot: { temp: 10, wind: 30, rain: 90 } },
              ],
            }],
          };
        },
      },
    });
    // The canonical seam carries the out-of-window items (derive flags
    // them outsideTrip). The compact widget is not loaded in this sandbox,
    // so pin the seam ourselves — same shape derive emits.
    sb.sandbox.window.InsightsWidgetAdvisories = {
      derive: function () {
        return [
          { icon: '🌧️', title: 'High rain probability 90%', sub: 'Waterproof layers essential.', severity: 'high' },
          { icon: '🌬️', title: 'Strong winds 38 km/h', sub: 'Wind-blocking layers recommended.', severity: 'med' },
          { icon: '🌧️', title: 'Heavy rain up to 90% at Mon Nov 9 13:00', sub: 'Precipitation peaks after your trip window — informational.', severity: 'med', outsideTrip: true },
          { icon: '🌧️', title: 'Heavy rain up to 100% at Tue Nov 10 16:00', sub: 'Precipitation peaks after your trip window — informational.', severity: 'med', outsideTrip: true },
        ];
      },
      valuation: null,
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    const high = slot._textByFingerprint['data-bind="at-insp-high-count"'] || '';
    const med = slot._textByFingerprint['data-bind="at-insp-med-count"'] || '';
    const sub = slot._textByFingerprint['data-bind="at-insp-insights-sub"'] || '';
    const listHtml = slot._textByFingerprint['#at-insp-insights-list'] || '';
    t.assert(/\b1 HIGH\b/.test(high), 'in-window HIGH counts once (got "' + high + '")');
    t.assert(/\b1 MED\b/.test(med), 'out-of-window meds are NOT in the MED count (got "' + med + '")');
    t.assert(/2 advisories found/.test(sub) && /2 more outside/.test(sub),
      'summary names the in-window total and the outside tail separately (got "' + sub + '")');
    t.assert(listHtml.indexOf('at-insp-out-window-sep') !== -1, 'outside items render below a separator row');
    const sepIdx = listHtml.indexOf('at-insp-out-window-sep');
    t.assert(listHtml.indexOf('High rain probability') < sepIdx
      && listHtml.indexOf('Strong winds') < sepIdx
      && listHtml.indexOf('Heavy rain up to 90%') > sepIdx
      && listHtml.indexOf('Heavy rain up to 100%') > sepIdx,
      'in-window rows sit above the separator, outside-window rows below');
    t.assert(listHtml.indexOf('Outside your trip window') !== -1, 'separator is labelled');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountInsightsFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
