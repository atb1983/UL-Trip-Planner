/**
 * PitchFullWidget.tests.js — Pitch Guide inspector panel tests.
 *
 * Coverage:
 *   1. Source check.
 *   2. Mount renders panel markup (template + fallback paths).
 *   3. Demo/API-key strategy: missing weather key inserts Add API key banner.
 *   4. Demo/API-key strategy: no live data → banner without CTA.
 *   5. Demo/API-key strategy: live weather → no banner.
 *   6. Unmount clears slot.
 *
 * Run:    node src/views/widgets/PitchFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'PitchFullWidget.mjs'), 'utf8');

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
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    querySelectorAll(selector) {
      const single = this.querySelector(selector);
      return single ? [single] : [];
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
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
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    PluginKeyAvailability: opts.pluginKeyAvailability || undefined,
    __tdWeatherService: opts.weatherService ? { getWeatherData: opts.weatherService.getWeatherData } : undefined,
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

function liveWeather() {
  return {
    current: { wind: 8, windDeg: 90, gust: 12, temp: 20, rain: 5 },
    days: [
      { current: { wind: 8, windDeg: 90, gust: 12, temp: 20, rain: 5 } },
      { current: { wind: 14, windDeg: 180, gust: 20, temp: 16, rain: 10 } }
    ]
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('PitchFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountPitchFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountPitchFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('PitchFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders the mockup drawer into the template body', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite' }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate; // shell renders the header template first
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('Pitch Guide Inspector') !== -1, 'renders drawer status row');
    t.assert(body.indexOf('pg-drawer-svg') !== -1, 'renders the campsite blueprint canvas');
    t.assert(body.indexOf('pg-drawer-windbar') !== -1, 'renders the weather & wind bar');
  });

  await tester.group('drawer interactive controls are emitted', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite' }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('data-pg-rotate') !== -1, 'rotation slider emitted');
    t.assert(body.indexOf('data-pg-align') !== -1, 'auto-align button emitted');
    t.assert(body.indexOf('data-pg-shelter="normal"') !== -1, 'shelter quick-selector emitted');
    t.assert(body.indexOf('data-pg-collapse') !== -1, 'tactical advice + staking collapsibles emitted');
    t.assert(body.indexOf('data-pg-full-day="0"') !== -1, 'day scrubber chips emitted');
  });

  await tester.group('mount fallback path fills the bare slot', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite' }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot(); // no template wrapper
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(slot._innerHTML.indexOf('Pitch Guide Inspector') !== -1, 'fallback renders the drawer html');
  });

  await tester.group('demo/API-key strategy: missing weather key inserts Add API key banner', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite' }; },
      pluginKeyAvailability: { computeStatus: function() { return { available: false }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const banner = slot._textByFingerprint['#at-insp-pitch-body|banner'] || '';
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('data-wf-demo-action="apikeys"') !== -1,
      'Add API key CTA rendered when weather key is missing');
    t.assert(body.indexOf('Add API key') !== -1, 'CTA label rendered');
    t.assert(body.indexOf('pg-drawer-svg') === -1,
      'no fabricated drawer is rendered without live weather');
    t.assert(body.indexOf('Lake Serene Shore') === -1,
      'no fabricated campsite is rendered without live weather');
  });

  await tester.group('demo/API-key strategy: no live data → banner without CTA', (t) => {
    const sb = buildSandbox({ atReadTripDraft: function() { return { origin: 'Yosemite' }; } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('Live pitch conditions unavailable') !== -1,
      'no-data title explains why the pitch score is unavailable');
    t.assert(body.indexOf('Connect live weather data') !== -1,
      'no-data body explains the required source');
    t.assert(body.indexOf('data-wf-demo-action') === -1,
      'no Add API key CTA when the key state is unknown');
    t.assert(body.indexOf('pg-drawer-svg') === -1,
      'no fabricated drawer is rendered without live weather');
    t.assert(body.indexOf('Sample conditions are shown') === -1,
      'no sample-condition explanation suggests fabricated data');
  });

  await tester.group('demo/API-key strategy: live weather keeps no banner', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite' }; },
      weatherService: { getWeatherData: function() { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(!(slot._textByFingerprint['#at-insp-pitch-body|banner'] || ''),
      'no demo banner when live weather is available');
  });

  await tester.group('celestial plugin OFF: moon phase not fetched for the full pitch guide', (t) => {
    // User request (extended gate): moon phase/illumination is celestial-
    // owned — with the celestial plugin disabled the full guide must not
    // call atComputeLunarPhase, even though it is on window.
    const calls = [];
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-14T06:00' }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    sb.sandbox.window.localStorage = {
      getItem: function (k) { return k === 'plugin_celestial' ? 'false' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    sb.sandbox.window.atComputeLunarPhase = function () { calls.push('moon'); return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(calls.length === 0, 'atComputeLunarPhase NOT called when the celestial plugin is off');

    // Plugin on → the moon factor is fetched for the sleep-quality score.
    const calls2 = [];
    const sb2 = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-14T06:00' }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    sb2.sandbox.window.atComputeLunarPhase = function () { calls2.push('moon'); return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    slot2.innerHTML = sb2.sandbox.window.PitchFullTemplate;
    sb2.sandbox.window.mountPitchFull(slot2);
    t.assert(calls2.length > 0, 'atComputeLunarPhase called when the celestial plugin is on');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountPitchFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
