/**
 * WeatherFullWidget.tests.js — Weather Detail inspector panel tests.
 *
 * Coverage (4 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks from draft.
 *   4. Unmount clears slot.
 *
 * Run:    node src/views/widgets/WeatherFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WeatherFullWidget.mjs'), 'utf8');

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
    getElementById(id) {
      if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
      return this._mkNode('#' + id);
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
        getAttribute: function() { return null; },
        setAttribute: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    localStorage: {
      getItem(k) { return opts.storage && opts.storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    atGetDraftMonth: opts.atGetDraftMonth || function() { return 6; },
    __tdWeatherService: opts.weatherService || null,
    PluginKeyAvailability: opts.pluginKeyAvailability || null,
    globalOpenPreferencesModal: opts.globalOpenPreferencesModal || function() {},
    // The mount wraps output in BaseWidget chrome — the harness must stub it.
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
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('WeatherFullWidget.mjs: freshness status contract', (t) => {
    t.assert(/cfw-data-status/.test(mjsSrc), 'normal WeatherFullWidget renders the shared status class');
    t.assert(/lastUpdated \|\| wx\.updatedAt \|\| wx\.timestamp \|\| wx\.fetchedAt/.test(mjsSrc), 'normal WeatherFullWidget consumes provider freshness metadata');
  });

  await tester.group('WeatherFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountWeatherFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountWeatherFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('WeatherFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherFull(slot);
    t.assert(slot._innerHTML.indexOf('widget-body') !== -1, 'renders panel body');
    t.assert(slot._innerHTML.indexOf('Weather Detail') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('4-Day Outlook') !== -1, 'renders forecast outlook');
  });

  await tester.group('mount populates data from draft', (t) => {
    const draft = { intensity: 'mod', origin: 'Mt. Whitney', forecastSource: 'live', durationDays: 4 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherFull(slot);
    t.assert(slot._innerHTML.indexOf('Mt. Whitney') !== -1, 'renders trip location');
    t.assert(slot._innerHTML.indexOf('source: live') !== -1, 'renders forecast source');
    t.assert(slot._innerHTML.indexOf('4 day trip') !== -1, 'renders duration context');
  });

  await tester.group('demo/API-key strategy: missing key shows banner + CTA', (t) => {
    // Provider reports the weather key is missing → honest Demo banner + setup CTA.
    const sb = buildSandbox({
      pluginKeyAvailability: { computeStatus: function() { return { available: false }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherFull(slot);
    t.assert(slot._innerHTML.indexOf('data-wf-demo-action="apikeys"') !== -1,
      'Add API key CTA rendered when key missing');
    t.assert(slot._innerHTML.indexOf('Add API key') !== -1, 'CTA label rendered');
  });

  await tester.group('demo/API-key strategy: live data suppresses banner', (t) => {
    const sb = buildSandbox({
      weatherService: { getWeatherData: function() { return { current: { temp: 22, wind: 8, rain: 10, uvi: 3 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherFull(slot);
    t.assert(slot._innerHTML.indexOf('data-wf-demo-action') === -1,
      'no demo CTA when live data is available');
    t.assert(slot._innerHTML.indexOf('All clear') !== -1, 'renders favorable conditions note');
  });

  await tester.group('warnings: the precipitation AMOUNT is stated beside the probability', (t) => {
    // 10% chance of 12 mm is the case a probability-only warning never sees:
    // the panel said nothing while the block was the wettest of the trip.
    const sb = buildSandbox({
      weatherService: { getWeatherData: function() {
        return { current: { temp: 12, wind: 8, rain: 10, precipMm: 12, uvi: 2 } };
      } },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherFull(slot);
    t.assert(slot._innerHTML.indexOf('12 mm / 3h') !== -1,
      'the amount is rendered as "12 mm / 3h"');
    t.assert(slot._innerHTML.indexOf('very heavy') !== -1,
      'the amount carries its own grade word beside the figure');
    t.assert(slot._innerHTML.indexOf('All clear') === -1,
      'a 12 mm block is never an all-clear panel');

    // …and an unstated amount changes nothing: no fabricated "0 mm".
    const dry = buildSandbox({
      weatherService: { getWeatherData: function() {
        return { current: { temp: 22, wind: 8, rain: 10, uvi: 3 } };
      } },
    });
    vm.runInContext(stripEsm(mjsSrc), dry.sandbox);
    const drySlot = buildMockSlot();
    dry.sandbox.window.mountWeatherFull(drySlot);
    t.assert(drySlot._innerHTML.indexOf('mm / 3h') === -1,
      'no amount line when the payload states none');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountWeatherFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
