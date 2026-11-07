/**
 * TimerFullWidget.tests.js — Trip Timer inspector panel tests.
 *
 * Run:    node src/views/widgets/TimerFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TimerFullWidget.mjs'), 'utf8');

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
    atDeriveTripState: opts.atDeriveTripState || function() { return 'pre-deploy'; },
    atLoadConfirmState: opts.atLoadConfirmState || function() { return null; },
  };
  if (opts.weather) win.__tdLastWeatherData = opts.weather;
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TimerFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountTimerFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountTimerFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('TimerFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerFull(slot);
    t.assert(/Trip Timer|widget\.timer\.title/.test(slot._innerHTML), 'renders title');
    t.assert(slot._innerHTML.indexOf('at-insp-timer-clock') !== -1, 'renders clock');
  });

  await tester.group('mount populates timer state from draft', (t) => {
    // Pre-deploy WITHOUT a start date: the countdown cannot be computed,
    // so the clock honestly shows the placeholder (not 00:00:00).
    const draft = { durationDays: 4 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atDeriveTripState: function() { return 'pre-deploy'; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-timer-clock"'] === '--:--:--',
      'clock placeholder for pre-deploy without startDate');
    t.assert(slot._textByFingerprint['data-bind="at-insp-timer-sub"'] !== undefined, 'subtitle populated');

    // Pre-deploy WITH a future startDate: countdown to launch.
    const future = new Date(Date.now() + 3 * 86400000 + 7200000); // +3d 2h
    const draft2 = { durationDays: 4, startDate: future.toISOString() };
    const sb2 = buildSandbox({
      atReadTripDraft: function() { return draft2; },
      atDeriveTripState: function() { return 'pre-deploy'; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountTimerFull(slot2);
    const cd = slot2._textByFingerprint['data-bind="at-insp-timer-clock"'];
    t.assert(/^3d \d{2}:\d{2}:\d{2}$/.test(cd), 'countdown shows 3d HH:MM:SS (got ' + cd + ')');

    // Pre-deploy WITH a past startDate: ready to start.
    const past = new Date(Date.now() - 60000).toISOString();
    const sb3 = buildSandbox({
      atReadTripDraft: function() { return { durationDays: 4, startDate: past }; },
      atDeriveTripState: function() { return 'pre-deploy'; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountTimerFull(slot3);
    t.assert(slot3._textByFingerprint['data-bind="at-insp-timer-clock"'] === '00:00:00',
      'clock shows 00:00:00 once the start date is in the past');
  });

  await tester.group('active trip: live badge + real pace + daylight remaining', (t) => {
    const deployTime = Date.now() - 7200000; // 2h ago
    const sunset = (Date.now() + 5400000) / 1000; // 1.5h from now (raw seconds)
    const sb = buildSandbox({
      atReadTripDraft: function() { return { distance: 6 }; },
      atDeriveTripState: function() { return 'active'; },
      atLoadConfirmState: function() { return { mission_deployed_at: String(deployTime) }; },
      weather: { days: [{ sunsetRaw: sunset }], location: 'Test' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-timer-badge"'] === 'Live',
      'badge reads Live (got "' + slot._textByFingerprint['data-bind="at-insp-timer-badge"'] + '")');
    t.assert(/^\d{2}:\d{2}:\d{2}$/.test(slot._textByFingerprint['data-bind="at-insp-timer-clock"']),
      'clock is the elapsed countup');
    // 6 km hike → 5.0 km/h base + breaks ≈ 4.3 km/h — SUGGESTED pace from
    // draft distance (never elapsed ÷ distance: that read an absurd "speed
    // so far" right after deploy — user report).
    t.assert(slot._textByFingerprint['data-bind="at-insp-timer-pace"'] === '4.3 km/h',
      'pace is the plan suggestion from draft distance (got "' + slot._textByFingerprint['data-bind="at-insp-timer-pace"'] + '")');
    // Sunset is 1.5h out; a sub-second mount delay can floor the minute
    // count (1h30m → 1h29m), so accept the 1h2x–1h30 range.
    t.assert(/^1h (2[0-9]|30)m left$/.test(slot._textByFingerprint['data-bind="at-insp-timer-daylight"'] || ''),
      'daylight remaining from weather sunset (got "' + slot._textByFingerprint['data-bind="at-insp-timer-daylight"'] + '")');
    t.assert(slot._innerHTML.indexOf('at-insp-timer-dots') === -1, 'no fabricated day-dots in the panel');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountTimerFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
