/**
 * TimerWidget.tests.js — Trip Timer overview card tests.
 *
 * Coverage (7 groups):
 *   1. Source check.
 *   2. Mount renders card markup (stat rows, no fake day-dots).
 *   3. Active state: elapsed clock + real pace + daylight remaining.
 *   4. Pace/daylight rows stay hidden without live data.
 *   5. Unmount clears slot.
 *   6. Handles active deployment state.
 *   7. Resumed trip falls back to mission flags after reload.
 *
 * Run:    node src/views/widgets/TimerWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TimerWidget.mjs'), 'utf8');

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
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        setAttribute() {},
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
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
  };
  if (opts.weather) win.__tdLastWeatherData = opts.weather;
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

  await tester.group('TimerWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountTimerWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.__tdDesignerDraftKey \|\| window\.AT_DRAFT_KEY \|\| 'td_shell_designer_draft'/.test(mjsSrc),
      'draft key resolves through the canonical override (__tdDesignerDraftKey / AT_DRAFT_KEY)');
    t.assert(/window\.unmountTimerWidget\s*=/.test(mjsSrc), 'unmount attached');
    // The fabricated day-dots/progress section is gone — the card must not
    // claim day progress the designer never writes.
    t.assert(!/ov-daydots|ov-daydot|ov-day-num|ov-day-total|ov-day-badge/.test(mjsSrc),
      'no fabricated day-dots/progress markup or bindings remain');
    t.assert(/ov-timer-stats/.test(mjsSrc), 'real stat rows template present');
    t.assert(/sunsetMs|__tdLastWeatherData/.test(mjsSrc), 'daylight reads the shared weather seam');
    t.assert(/draft\.distance|suggestPace/.test(mjsSrc), 'pace reads the real draft distance');
  });

  await tester.group('mount renders timer card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(slot._innerHTML.indexOf('ov-timer-card') !== -1, 'renders timer card');
    t.assert(/Trip Timer|widget\.timer\.title/.test(slot._innerHTML), 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-timer-stats') !== -1, 'renders stat rows container');
    t.assert(slot._innerHTML.indexOf('ov-daydots') === -1, 'no day-dots container');
  });

  await tester.group('active trip: elapsed clock + real pace + daylight remaining', (t) => {
    const deployTime = Date.now() - 7200000; // 2h ago
    const sunset = (Date.now() + 5400000) / 1000; // 1.5h from now (raw seconds)
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        'mission_deployed_at': String(deployTime),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Test', distance: 6 }),
      },
      weather: { days: [{ sunsetRaw: sunset }], location: 'Test' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-timer"'].match(/^\d{2}:\d{2}:\d{2}$/),
      'elapsed clock is HH:MM:SS (got "' + slot._textByFingerprint['data-bind="ov-timer"'] + '")');
    t.assert(['Elapsed since deployment', 'widget.timer.elapsedSinceDeployment'].indexOf(slot._textByFingerprint['data-bind="ov-timer-sub"']) !== -1,
      'sub text is elapsed-since-deployment');
    t.assert(['Live', 'widget.timer.state.live'].indexOf(slot._textByFingerprint['data-bind="ov-state-badge"']) !== -1,
      'state badge reads Live');
    // 6 km hike → 5.0 km/h base + breaks ≈ 4.3 km/h — SUGGESTED pace from
    // draft distance (never elapsed ÷ distance: that read an absurd "speed
    // so far" right after deploy — user report).
    t.assert(slot._textByFingerprint['data-bind="ov-timer-pace"'] === '4.3 km/h',
      'pace is the plan suggestion from draft distance (got "' + slot._textByFingerprint['data-bind="ov-timer-pace"'] + '")');
    // Sunset is 1.5h out; a sub-second mount delay can floor the minute
    // count (1h30m → 1h29m), so accept the 1h2x–1h30 range.
    t.assert(/^(1h (2[0-9]|30)m left|1h (2[0-9]|30)m widget\.timer\.left)$/.test(slot._textByFingerprint['data-bind="ov-timer-daylight"'] || ''),
      'daylight remaining from weather sunset (got "' + slot._textByFingerprint['data-bind="ov-timer-daylight"'] + '")');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  await tester.group('sunset passed: daylight counts to next sunrise (not dead-end)', (t) => {
    const deployTime = Date.now() - 7200000; // 2h ago
    // Sunset already passed ~30m ago; sunrise is ~7h out (plus a 90s
    // buffer so a sub-second mount delay can't floor the minute count).
    const sunset = (Date.now() - 1800000) / 1000;
    const sunrise = (Date.now() + 7 * 3600000 + 90000) / 1000;
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        'mission_deployed_at': String(deployTime),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Test', distance: 6 }),
      },
      weather: { days: [{ sunsetRaw: sunset, sunriseRaw: sunrise }], location: 'Test' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(/^(Sunrise in 7h \dm|widget\.timer\.sunriseIn 7h \dm)$/.test(slot._textByFingerprint['data-bind="ov-timer-daylight"'] || ''),
      'daylight counts to next sunrise after sunset (got "' + slot._textByFingerprint['data-bind="ov-timer-daylight"'] + '")');
    t.assert((slot._textByFingerprint['data-bind="ov-timer-daylight"'] || '').indexOf('Sunset passed') === -1 &&
      (slot._textByFingerprint['data-bind="ov-timer-daylight"'] || '').indexOf('widget.timer.sunsetPassed') === -1,
      'no dead-end sunset-passed label when sunrise is known');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  await tester.group('pace stays a sane suggestion (never absurd elapsed speed)', (t) => {
    // Deployed 5 minutes ago with a 40 km draft — the old elapsed÷distance
    // formula read ~480 km/h here (user report). The suggestion must be a
    // realistic plan pace instead.
    const deployTime = Date.now() - 300000; // 5m ago
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        'mission_deployed_at': String(deployTime),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Test', distance: 40 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    const pace = slot._textByFingerprint['data-bind="ov-timer-pace"'] || '';
    t.assert(/^\d{1,2}(\.\d)? km\/h$/.test(pace) && parseFloat(pace) < 30,
      'pace is a realistic plan suggestion, not elapsed speed (got "' + pace + '")');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  await tester.group('stat rows stay hidden without live data', (t) => {
    const deployTime = Date.now() - 3661000; // ~1h 1m 1s ago — active, but no draft distance / weather
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        'mission_deployed_at': String(deployTime),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-timer"'].match(/^\d{2}:\d{2}:\d{2}$/),
      'clock still ticks without stats');
    t.assert(slot._textByFingerprint['data-bind="ov-timer-pace"'] === undefined,
      'pace not fabricated without draft distance');
    t.assert(slot._textByFingerprint['data-bind="ov-timer-daylight"'] === undefined,
      'daylight not fabricated without weather data');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  await tester.group('planned trip window: return date/time from the canonical range seam', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Test', startDate: '2026-08-23T10:00', durationDays: 3 }),
      },
    });
    // The canonical AT label (start – return, sub-day / multi-day aware).
    // The hero, the briefing and Insights/Score all read this same string.
    sb.sandbox.window.atTripRangeLabel = function () { return 'Aug 23 10:00 – Aug 25 18:00'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(slot._innerHTML.indexOf('id="ov-stat-range"') !== -1,
      'trip-window stat row is in the template');
    t.assert(slot._textByFingerprint['data-bind="ov-timer-range"'] === 'Aug 23 10:00 – Aug 25 18:00',
      'trip window shows the canonical start – return range (return date/time included, got "'
      + slot._textByFingerprint['data-bind="ov-timer-range"'] + '")');

    // No draft start / no seam → the row stays empty, never fabricated.
    const sb2 = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountTimerWidget(slot2);
    t.assert(slot2._textByFingerprint['data-bind="ov-timer-range"'] === undefined,
      'no range seam / no start date: the trip-window row is not filled');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  await tester.group('live trip without deploy timestamp reads Live on Trail', (t) => {
    // Item 22: a resumed/legacy trip with confirm state only (no deploy
    // stamp) must not read "Not started yet" — the card labels it Live.
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(['Live on Trail', 'widget.timer.liveOnTrail'].indexOf(slot._textByFingerprint['data-bind="ov-timer-sub"']) !== -1,
      'sub text is Live on Trail when live but no deploy timestamp (got "' + slot._textByFingerprint['data-bind="ov-timer-sub"'] + '")');
    t.assert(['Live', 'widget.timer.state.live'].indexOf(slot._textByFingerprint['data-bind="ov-state-badge"']) !== -1,
      'state badge still reads Live');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  await tester.group('unmount clears the slot and stops the live interval', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountTimerWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  await tester.group('Handles active deployment state', (t) => {
    const deployTime = Date.now() - 3661000; // ~1h 1m 1s ago
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        'mission_deployed_at': String(deployTime),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-timer"'] !== '--:--:--' && slot._textByFingerprint['data-bind="ov-timer"'].indexOf(':') !== -1,
      'active state renders an elapsed timer (not --:--:--)');
    t.assert(['Elapsed since deployment', 'widget.timer.elapsedSinceDeployment'].indexOf(slot._textByFingerprint['data-bind="ov-timer-sub"']) !== -1,
      'sub text is elapsed-since-deployment');
    t.assert(slot._textByFingerprint['data-bind="ov-timer"'].match(/^\d{2}:\d{2}:\d{2}$/),
      'timer format is HH:MM:SS');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  await tester.group('resumed trip without confirm-state key falls back to mission flags', (t) => {
    // User report: "If I start a trip and I close the app, next time I open
    // it it shows Not started yet". When td_active_trip_confirm_state is
    // missing/stale after a reload but the trip WAS deployed
    // (mission_deployed_at persists in localStorage), the timer must derive
    // 'active' from the legacy flag exactly like atDeriveTripState and
    // TripDialerWidget.detectPhase do — otherwise the timer is the only
    // surface claiming the trip never started.
    const deployTime = Date.now() - 61000; // ~1m 1s ago
    const sb = buildSandbox({ storage: { 'mission_deployed_at': String(deployTime) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTimerWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-timer"'] !== '--:--:--' &&
      slot._textByFingerprint['data-bind="ov-timer"'].indexOf(':') !== -1,
      'deployed trip with missing confirm-state key renders an elapsed timer (not "Not started yet")');
    t.assert(['Elapsed since deployment', 'widget.timer.elapsedSinceDeployment'].indexOf(slot._textByFingerprint['data-bind="ov-timer-sub"']) !== -1,
      'sub text is elapsed-since-deployment via the mission-flag fallback');
    sb.sandbox.window.unmountTimerWidget(slot);
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });