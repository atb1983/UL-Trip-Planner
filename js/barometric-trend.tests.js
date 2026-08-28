/**
 * js/barometric-trend.tests.js — BarometricTrend engine tests (PR-TF.7).
 * Pure Node — no DOM required. Run: node js/barometric-trend.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'barometric-trend.mjs'), 'utf8');

function load() {
  const store = new Map();
  const sandbox = {
    window: {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
      }
    },
    Date,
    JSON,
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'barometric-trend.mjs' });
  return { BT: sandbox.window.BarometricTrend, store };
}

let passed = 0;
let failed = 0;
const failures = [];
function t(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e.message}`);
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}
function eq(actual, expected, msg) {
  assert.deepStrictEqual(actual, expected, msg);
}

const T0 = 1_700_000_000_000;

// ── recordSample / storage ────────────────────────────────────────────
{
  const { BT, store } = load();
  t('recordSample rejects non-finite hpa', () => {
    assert.strictEqual(BT.recordSample(NaN), 0);
    assert.strictEqual(BT.recordSample('1013'), 0);
  });
  t('recordSample appends and persists', () => {
    BT.clearSamples();
    assert.strictEqual(BT.recordSample(1013.0, { t: T0, source: 'test' }), 1);
    assert.strictEqual(BT.recordSample(1012.0, { t: T0 + 3600_000 }), 2);
    const stored = JSON.parse(store.get('td_pressure_history'));
    assert.strictEqual(stored.length, 2);
    assert.strictEqual(stored[0].hpa, 1013);
    assert.strictEqual(stored[1].t, T0 + 3600_000);
  });
  t('recordSample dedupes near-identical recent samples', () => {
    BT.clearSamples();
    BT.recordSample(1013.0, { t: T0 });
    // Same value 30 min later → timestamp refresh, no duplicate
    BT.recordSample(1013.2, { t: T0 + 30 * 60_000 });
    assert.strictEqual(BT.getSamples().length, 1);
    // Real change → new sample
    BT.recordSample(1009.0, { t: T0 + 90 * 60_000 });
    assert.strictEqual(BT.getSamples().length, 2);
  });
  t('recordSample caps history at MAX_SAMPLES', () => {
    BT.clearSamples();
    for (let i = 0; i < 110; i++) {
      BT.recordSample(1013 - (i % 5), { t: T0 + i * 60_000 });
    }
    assert.strictEqual(BT.getSamples().length, BT.MAX_SAMPLES);
    // Oldest dropped — first retained sample starts after 14 dropped
    assert.strictEqual(BT.getSamples()[0].t, T0 + 14 * 60_000);
  });
  t('getSamples tolerates malformed storage', () => {
    store.set('td_pressure_history', '{not json');
    assert.strictEqual(BT.getSamples().length, 0);
    store.set('td_pressure_history', JSON.stringify([{ t: 'x', hpa: 1 }]));
    assert.strictEqual(BT.getSamples().length, 0);
    store.set('td_pressure_history', JSON.stringify([{ t: 1, hpa: 2 }, 'junk']));
    assert.strictEqual(BT.getSamples().length, 1);
  });
}

// ── trendOf ───────────────────────────────────────────────────────────
{
  const { BT } = load();
  // trendOf anchors windows on Date.now(), so build sample timestamps
  // relative to the real clock (never a fixed epoch).
  const NOW = Date.now();
  const H = 3600_000;
  const mk = (values, start, stepMs) =>
    values.map((hpa, i) => ({ t: start + i * stepMs, hpa }));

  t('trendOf steady when flat', () => {
    const s = mk([1013, 1013.2, 1013.1], NOW - 8 * H, 4 * H);
    const tr = BT.trendOf(s);
    assert.strictEqual(tr.direction, 'steady');
    assert.strictEqual(tr.stormRisk, false);
    assert.ok(tr.delta3h != null && tr.delta3h < 0.5, 'small delta classified steady');
  });
  t('trendOf rising vs rising-fast', () => {
    // 1013 → 1014 over 3h → rising; → 1016 → rising-fast
    const s1 = mk([1013, 1014], NOW - 3 * H, 3 * H);
    assert.strictEqual(BT.trendOf(s1).direction, 'rising');
    const s2 = mk([1013, 1015.7], NOW - 3 * H, 3 * H);
    assert.strictEqual(BT.trendOf(s2).direction, 'rising-fast');
  });
  t('trendOf dropping + storm signal', () => {
    const s = mk([1013, 1010], NOW - 3 * H, 3 * H);
    const tr = BT.trendOf(s);
    assert.strictEqual(tr.direction, 'dropping-fast');
    assert.strictEqual(tr.stormRisk, true);
    assert.ok(/storm/i.test(tr.label));
  });
  t('trendOf storm signal from a sparse long gap', () => {
    // A reading 6h ago + the newest → both the 3h and 6h windows are
    // bounded by the old reading; a −4.5 hPa fall flags the storm signal.
    const s = [
      { t: NOW - 6 * H, hpa: 1016 },
      { t: NOW - 1000, hpa: 1011.5 }
    ];
    const tr = BT.trendOf(s);
    assert.strictEqual(tr.stormRisk, true);
    assert.strictEqual(tr.delta6h, -4.5);
    assert.strictEqual(tr.direction, 'dropping-fast');
  });
  t('trendOf deltas null when no reading bounds the window', () => {
    // Only readings from the last hour → nothing at-or-before the 3h/6h
    // cutoffs → 3h/6h deltas null; 1h delta drives direction.
    const s = mk([1013, 1011.5], NOW - H, H);
    const tr = BT.trendOf(s);
    assert.strictEqual(tr.delta3h, null);
    assert.strictEqual(tr.delta6h, null);
    assert.strictEqual(tr.stormRisk, false);
    assert.strictEqual(tr.direction, 'dropping');
    assert.strictEqual(tr.delta1h, -1.5);
  });
  t('trendOf empty/single sample is steady, no deltas', () => {
    const tr = BT.trendOf([{ t: NOW, hpa: 1013 }]);
    assert.strictEqual(tr.direction, 'steady');
    assert.strictEqual(tr.stormRisk, false);
    assert.strictEqual(tr.delta1h, null);
  });
}

// ── sparklineSvg ──────────────────────────────────────────────────────
{
  const { BT } = load();
  t('sparklineSvg flat-dash for <2 samples', () => {
    const svg = BT.sparklineSvg([{ t: 1, hpa: 1013 }]);
    assert.ok(svg.startsWith('<svg'), 'svg element');
    assert.ok(/stroke-dasharray/.test(svg), 'dashed placeholder');
  });
  t('sparklineSvg polyline for 2+ samples with numeric-only content', () => {
    const svg = BT.sparklineSvg([
      { t: 1, hpa: 1013 },
      { t: 2, hpa: 1011 },
      { t: 3, hpa: 1010 }
    ]);
    assert.ok(/<polyline points=/.test(svg), 'polyline present');
    assert.ok(!/</.test(svg.replace(/<[^>]*>/g, '').replace(/[^<]*/g, '')), 'no stray markup');
    // All interpolated content is numeric — no user text path.
  });
  t('sparklineSvg honors custom size/stroke', () => {
    const svg = BT.sparklineSvg([{ t: 1, hpa: 1 }, { t: 2, hpa: 2 }], { width: 60, height: 20, stroke: '#ef4444' });
    assert.ok(/width="60"/.test(svg));
    assert.ok(/stroke="#ef4444"/.test(svg));
  });
}

// ── window bridge ─────────────────────────────────────────────────────
{
  const { BT } = load();
  t('window.BarometricTrend bridge exposes the full API', () => {
    assert.strictEqual(typeof BT.recordSample, 'function');
    assert.strictEqual(typeof BT.getSamples, 'function');
    assert.strictEqual(typeof BT.clearSamples, 'function');
    assert.strictEqual(typeof BT.trendOf, 'function');
    assert.strictEqual(typeof BT.sparklineSvg, 'function');
    assert.strictEqual(BT.STORAGE_KEY, 'td_pressure_history');
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
