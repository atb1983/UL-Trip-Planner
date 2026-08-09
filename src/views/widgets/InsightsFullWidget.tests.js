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

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    atDeriveAdvisories: opts.atDeriveAdvisories || function() { return []; },
    __tdWeatherService: opts.weatherService || null,
    PluginKeyAvailability: opts.pluginKeyAvailability || null,
    globalOpenPreferencesModal: opts.globalOpenPreferencesModal || function() {},
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('InsightsFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountInsightsFull\s*=/.test(mjsSrc), 'mount attached');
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
    t.assert(/Tick season|No active warnings|Hunting season/.test(listHtml),
      'seasonal advisory content rendered');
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

  await tester.group('demo/API-key strategy: live data badge without banner', (t) => {
    // draft is passed via props (mount uses readTripDraft → localStorage
    // otherwise, which the harness does not stub).
    const draft = { origin: 'Yosemite', lat: 37.8, lon: -119.5 };
    const sb = buildSandbox({
      weatherService: { getWeatherData: function() { return { current: { wind: 8, temp: 20, rain: 5, uvi: 2 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInsightsFull(slot, { draft: draft });
    // Badge text is written via the #id node (querySelector('#at-insp-insights-badge')).
    t.assert(slot._textByFingerprint['#at-insp-insights-badge'] === 'Live data',
      'badge reads Live data when weather service returns current conditions');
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
