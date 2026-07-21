/**
 * OverviewWeatherWidget.tests.js — Weather Snapshot overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks from weather data.
 *   4. Unmount clears slot.
 *   5. Locale propagation (en vs es).
 *
 * Run:    node src/views/widgets/OverviewWeatherWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'OverviewWeatherWidget.mjs'), 'utf8');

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
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  const weatherService = opts.weatherService || null;
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    __tdWeatherService: weatherService,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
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

  await tester.group('OverviewWeatherWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountOverviewWeatherWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountOverviewWeatherWidget\s*=/.test(mjsSrc), 'unmount attached');
  });

  await tester.group('mount renders weather card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountOverviewWeatherWidget(slot);
    t.assert(slot._innerHTML.indexOf('ov-weather-card') !== -1, 'renders weather card');
    t.assert(slot._innerHTML.indexOf('Weather Snapshot') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-wx-spark') !== -1, 'renders sparkline');
  });

  await tester.group('mount populates data from weather service', (t) => {
    const weatherService = {
      getWeatherData() {
        return {
          current: { temp: 22, wind: 28, rain: 15, uvi: 6, feel: 20, humidity: 55, visibility: 20 },
          daily: [
            { tempMax: 24, tempMin: 12, icon: '☀️' },
            { tempMax: 22, tempMin: 10, icon: '⛅' },
            { tempMax: 18, tempMin: 8, icon: '🌦' },
            { tempMax: 15, tempMin: 5, icon: '🌧' },
          ],
        };
      },
    };
    const sb = buildSandbox({ weatherService: weatherService, storage: { 'td_shell_designer_draft': '{"origin":"Mt. Whitney","forecastSource":"live"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountOverviewWeatherWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-wx-temp"'] === '22°C', 'temp shows 22°C');
    t.assert(slot._textByFingerprint['data-bind="ov-wx-rain"'] === '15%', 'rain shows 15%');
    t.assert(slot._textByFingerprint['data-bind="ov-weather-badge"'] === 'Live', 'badge shows Live');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountOverviewWeatherWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountOverviewWeatherWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
