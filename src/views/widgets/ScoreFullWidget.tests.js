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
    atComputeWeatherScore: opts.atComputeWeatherScore || function() { return 75; },
    PluginKeyAvailability: opts.pluginKeyAvailability || undefined,
    __tdWeatherService: opts.weatherService ? { getWeatherData: opts.weatherService.getWeatherData } : undefined,
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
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

  await tester.group('demo/unavailable: no live source flips badge to Demo data (parity with widget)', (t) => {
    const draft = { origin: 'Yosemite' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeWeatherScore: function() { return 85; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountScoreFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-badge"'] === 'Demo data',
      'badge reads Demo data without a live source');
    // User request: the demo badge carries the demo signal — the verdict
    // keeps showing the REAL score data (score 85 → 'Well dialed').
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Well dialed',
      'verdict keeps the real score advice (no preview copy)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-value"'] === '85', 'score still populated');
  });

  await tester.group('demo/API-key strategy: missing weather key flips badge to Demo data (parity with widget)', (t) => {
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
    t.assert(badge === 'Demo data', 'badge reads Demo data when weather key missing');
    // User request: the verdict/sub keep showing the real score data — the
    // badge + demo dialog are the only demo signal.
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-verdict"'] === 'Well dialed',
      'verdict keeps the real score advice (no demo copy)');
    t.assert(slot._textByFingerprint['data-bind="at-insp-score-sub"'] === 'Strong readiness. No major concerns.',
      'sub keeps the real score sub (no demo copy)');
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
