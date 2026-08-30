/**
 * js/point-forecast.tests.js — PointForecast helpers (PR-TF.27).
 * Pure Node. Run: node js/point-forecast.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'point-forecast.mjs'), 'utf8');

function load() {
  const sandbox = { window: {}, console };
  sandbox.module = { exports: {} };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'point-forecast.mjs' });
  return sandbox.module.exports;
}

let passed = 0;
let failed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}

const PF = load();

const SAMPLE = {
  current: {
    time: '2026-08-28T14:00',
    temperature_2m: 18.4,
    apparent_temperature: 16.1,
    precipitation: 0.2,
    weather_code: 61,
    wind_speed_10m: 12.7,
  },
  hourly: {
    time: ['2026-08-28T15:00', '2026-08-28T16:00', '2026-08-28T17:00'],
    temperature_2m: [18.9, 19.2, 18.1],
    precipitation_probability: [30, 55, 70],
    weather_code: [61, 63, 80],
  },
};

t('forecastUrl builds the Open-Meteo endpoint', () => {
  const u = PF.forecastUrl(40.4, -3.7);
  assert.ok(u.startsWith('https://api.open-meteo.com/v1/forecast?latitude=40.4&longitude=-3.7'));
  assert.ok(u.includes('current=temperature_2m'));
  assert.ok(u.includes('hourly=temperature_2m'));
  assert.strictEqual(PF.forecastUrl(NaN, 1), '');
  assert.strictEqual(PF.forecastUrl('x', 'y'), '');
});

t('codeKind maps WMO codes to bands', () => {
  assert.strictEqual(PF.codeKind(0), 'clear');
  assert.strictEqual(PF.codeKind(2), 'clouds');
  assert.strictEqual(PF.codeKind(45), 'fog');
  assert.strictEqual(PF.codeKind(53), 'drizzle');
  assert.strictEqual(PF.codeKind(65), 'rain');
  assert.strictEqual(PF.codeKind(73), 'snow');
  assert.strictEqual(PF.codeKind(81), 'showers');
  assert.strictEqual(PF.codeKind(95), 'thunder');
  assert.strictEqual(PF.codeKind(999), '');
  assert.strictEqual(PF.codeKind('bad'), '');
});

t('parseForecast normalizes current + hourly', () => {
  const fc = PF.parseForecast(SAMPLE);
  assert.strictEqual(fc.tempC, 18.4);
  assert.strictEqual(fc.feelsC, 16.1);
  assert.strictEqual(fc.precipMm, 0.2);
  assert.strictEqual(fc.windKmh, 12.7);
  assert.strictEqual(fc.code, 61);
  assert.strictEqual(fc.kind, 'rain');
  assert.strictEqual(fc.hourly.length, 3);
  assert.strictEqual(fc.hourly[1].precipProb, 55);
  assert.strictEqual(fc.hourly[2].kind, 'showers');
});

t('parseForecast rejects malformed payloads', () => {
  assert.strictEqual(PF.parseForecast(null), null);
  assert.strictEqual(PF.parseForecast({}), null);
  assert.strictEqual(PF.parseForecast({ current: {} }), null);
  assert.strictEqual(PF.parseForecast({ current: { temperature_2m: 'bad' } }), null);
  // Current present but no hourly arrays → still usable, empty horizon.
  const bare = PF.parseForecast({ current: { temperature_2m: 5 } });
  assert.strictEqual(bare.tempC, 5);
  assert.strictEqual(bare.hourly.length, 0);
});

t('summarize gives the 3-hour horizon', () => {
  const rows = PF.summarize(PF.parseForecast(SAMPLE));
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[0].hour, '15:00');
  assert.strictEqual(rows[0].kind, 'rain');
  assert.strictEqual(rows[1].precipProb, 55);
  assert.strictEqual(JSON.stringify(PF.summarize(null)), '[]');
});

t('exposure: window.PointForecast bridge, GAS-include safe', () => {
  assert.ok(/window\.PointForecast\s*=/.test(SRC));
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
});

t('regression: overlay CSS is injected (dialog must not render unstyled)', () => {
  // Without this the dialog opens with no fixed positioning and appears to
  // "do nothing" from the waypoint menu (user report).
  assert.ok(/function _ensureCss/.test(SRC) && /pf-css/.test(SRC),
    'a one-time _ensureCss injects the pf overlay stylesheet');
  assert.ok(/openForecastDialog[\s\S]{0,120}?_ensureCss\(\)/.test(SRC),
    'openForecastDialog calls _ensureCss before rendering');
  assert.ok(/style\.textContent = PF_CSS/.test(SRC),
    'the injected <style> carries PF_CSS');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
