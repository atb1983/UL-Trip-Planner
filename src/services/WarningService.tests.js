/**
 * src/services/WarningService.tests.js
 * ======================================
 * Regression tests for the falsy-0 bug class in WarningService:
 * `parseInt(x) || default` treated a genuine 0 as "missing" and
 * substituted the sentinel, which silently suppressed cold hazards
 * for exactly-freezing days (minFeel 0°C → 99) and mis-graded dog
 * run/cycle advice (0°C RealFeel → air temperature).
 *
 * Uses the in-house SimpleTester + dynamic ESM import pattern
 * (matches advice-content.tests.js / WeatherProcessingService.tests.js).
 *
 * Run with:    node src/services/WarningService.tests.js
 */

'use strict';

const path = require('path');
const moduleUrl = 'file://' + path.join(__dirname, 'WarningService.mjs');

// THEME is a browser global; WarningService references it as a bare
// identifier (Theme.mjs exports it to the window in the shell). Expose it
// on globalThis so the module's render helpers resolve under Node.
globalThis.THEME = {
  SEMANTIC: { CRITICAL: '#e74c3c', WARNING: '#f59e0b', CAUTION: '#e67e22', HIGHLIGHT: '#06b6d4', INFO: '#3b82f6' },
  PALETTE: { GREEN: '#2ecc71', ORANGE: '#e67e22', BLUE_LIGHT: '#3b82f6', TEAL: '#14b8a6' },
};

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }
  async group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    await Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) {
      this.failures.forEach(f => console.log(`  - ${f}`));
      return false;
    }
    return true;
  }
}

(async () => {
  const { WarningService } = await import(moduleUrl);
  const tester = new SimpleTester();

  // summarizeDayHazards filters forecast alerts by title keywords. A cold
  // alert title containing "cold" triggers the minFeel check. The slot with
  // feel 0°C must keep minFeel = 0 (not 99) so the hazard is attributed.
  const day = { dateLabel: '01/08' };

  function runCold(forecastAlerts) {
    return WarningService.summarizeDayHazards(day, forecastAlerts, false);
  }

  // The real caller (SituationReportPresenter.mjs:814-815) builds
  // `alertsWithSlots = [...forecastAlerts]; alertsWithSlots.slots = missionSlots`
  // — an array with a `.slots` property attached, NOT per-alert slots.
  function withSlots(alerts, slots) {
    const arr = [...alerts];
    arr.slots = slots;
    return arr;
  }

  await tester.group('summarizeDayHazards falsy-0 (0°C min feel)', async (t) => {
    const alerts = [{
      title: '🧊 COLD ALERT (01/08)',
      text: 'RealFeel is 0°C',
      severity: 2,
      isForecast: true,
    }];
    const summary = runCold(withSlots(alerts, [{ dt: 1785600000, feel: '0', temp: '2', wind: 5, rain: 0 }]));
    // A 0°C min feel is below THERMAL_ADVISORY_LOW (default 8) → hazard kept.
    t.assert(summary.titles.length === 1, '0°C feel slot keeps the cold hazard (titles length 1)');
    t.assert(summary.hasHazard === true, '0°C feel slot → hasHazard true');
  });

  await tester.group('summarizeDayHazards genuine missing feel (undefined)', async (t) => {
    const alerts = [{
      title: '🧊 COLD ALERT (01/08)',
      text: 'RealFeel is ?',
      severity: 2,
      isForecast: true,
    }];
    const summary = runCold(withSlots(alerts, [{ dt: 1785600000, temp: '2', wind: 5, rain: 0 }]));
    // Missing feel is the only case the 99 sentinel should apply to.
    // THERMAL_ADVISORY_LOW is 8, so 99 is not < 8 → hazard dropped.
    t.assert(summary.titles.length === 0, 'missing feel → sentinel 99 → no cold hazard (titles length 0)');
  });

  await tester.group('dog run advice falsy-0 (0°C feel, no slots)', async (t) => {
    const added = [];
    const ctx = {
      dogComing: true,
      activity: 'Trail Running 🏃',
      weatherObj: { missionSlots: [] },
      feel: '0',   // genuine 0°C RealFeel — must NOT fall through to temp
      temp: 18,
      humidity: 50,
      add: function (text, type, title, color, severity = 0) { added.push({ text, type, title, color, severity }); },
    };
    const { AdviceModules } = await import(moduleUrl);
    AdviceModules.DogRunningAdvice.check(ctx);
    // f = 0 → `f < 16` → PERFECT branch (severity 0). The falsy-0 bug would
    // have substituted temp=18 → f=18 → MODERATE CAUTION (severity 1).
    t.assert(added.length === 1, '0°C feel fallback → exactly one dog alert added');
    t.assert(added[0] && added[0].severity === 0,
      `0°C feel → PERFECT branch (severity 0), got severity ${added[0] && added[0].severity}`);
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})();
