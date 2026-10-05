#!/usr/bin/env node
/**
 * src/services/AstroEventsMeteorShower.tests.js
 * ────────────────────────────────────────────────���────────────────
 * Regression suite for the meteor-shower almanac.
 *
 * BUG: Celestial Outlook showed no meteor showers at all. The almanac
 * (`REAL_METEOR_SHOWERS`, nine real annual showers with published ZHR)
 * needed no provider and no API key, but it was computed *inside*
 * `_computeRealUpcomingEvents` — which opened with
 *   `if (!ASTRONOMY_ENGINE_AVAILABLE) return [];`
 * and wrapped the whole engine loop in one `try`. Two failure modes:
 *   1. The browser-inlined copy of this module (the build strips the
 *      astronomy-engine import line), or any environment where the engine
 *      does not resolve → guard trips → zero events, including showers.
 *   2. The engine loop throws part-way (flaky eclipse/quarter search) →
 *      `catch` returns the partial list. The meteor loop ran LAST, so a
 *      throw earlier silently deleted every shower while leaving the
 *      earlier events in place — an intermittent, unexplainable symptom.
 *
 * The fix hoists the almanac into `computeMeteorShowerEvents()` — pure
 * `new Date(y, m, d, 12)` arithmetic, zero engine symbols — and calls it
 * unconditionally, before the guard and outside the engine `try`.
 *
 * These tests load the REAL module with its astronomy-engine import
 * removed, reproducing environment (1) exactly (same transform the build
 * pipeline applies), then assert showers still come back.
 *
 * Run: node src/services/AstroEventsMeteorShower.tests.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVICE_PATH = path.join(__dirname, 'AstroEventsService.mjs');

(async () => {
  const service = await import('./AstroEventsService.mjs');

  // ── 1. The pure almanac itself ───────────────────────────────────────
  assert.equal(typeof service.computeMeteorShowerEvents, 'function',
    'computeMeteorShowerEvents is exported');

  // 5 Oct 2026 + 180 days → Orionids (Oct 21), Leonids (Nov 17) and
  // Geminids (Dec 13) all fall inside. This is the window the user's
  // session used, and the reason "quiet season" was never a valid answer.
  const start = new Date(2026, 9, 1, 8, 0, 0);
  const showers = service.computeMeteorShowerEvents(start, 180);
  const names = showers.map(e => e.name);

  assert.ok(names.includes('Meteor Shower: Orionids'), 'Orionids present in the Oct→Mar window');
  assert.ok(names.includes('Meteor Shower: Leonids'), 'Leonids present in the Oct→Mar window');
  assert.ok(names.includes('Meteor Shower: Geminids'), 'Geminids present in the Oct→Mar window');
  assert.ok(!names.includes('Meteor Shower: Perseids'),
    'Perseids (Aug peak) fall before the window and must not appear');

  for (const ev of showers) {
    assert.equal(ev.type, 'meteor', `${ev.name} carries type 'meteor'`);
    assert.equal(typeof ev.zhr, 'number', `${ev.name} carries a numeric zhr`);
    assert.ok(ev.zhr > 0, `${ev.name} has a positive peak rate`);
    assert.ok(ev.date instanceof Date && !isNaN(ev.date.getTime()),
      `${ev.name} has a real Date`);
    const t = ev.date.getTime();
    assert.ok(t >= start.getTime() && t <= start.getTime() + 180 * 86400000,
      `${ev.name} falls inside the requested window`);
  }

  const times = showers.map(e => e.date.getTime());
  assert.deepEqual(times, [...times].sort((a, b) => a - b),
    'almanac output is chronologically sorted');

  // Empty window between seasons must still be empty (not a silent
  // "always returns something" fallback).
  assert.deepEqual(service.computeMeteorShowerEvents(new Date(2026, 1, 10), 20), [],
    'a window with no peak returns [] — the fix did not make this always-truthy');

  // Malformed input must not throw.
  assert.deepEqual(service.computeMeteorShowerEvents(null, 180), [], 'null start date → []');
  assert.deepEqual(service.computeMeteorShowerEvents(new Date('nope'), 180), [], 'invalid Date → []');

  // ── 1b. The normal (engine available) merged path still has showers ──
  // Hoisting must not drop showers where astronomy-engine IS present:
  // moons/eclipses from the engine, showers from the almanac, one list.
  const merged = service.computeRealUpcomingEvents(start, 180);
  const mergedTypes = new Set(merged.map(e => e.type));
  assert.ok(mergedTypes.has('meteor'),
    'merged computed list still contains showers with the engine available');
  assert.ok(mergedTypes.has('moon'),
    'merged computed list still contains astronomy-engine moon phases');
  const mergedTimes = merged.map(e => e.date.getTime());
  assert.deepEqual(mergedTimes, [...mergedTimes].sort((a, b) => a - b),
    'merged computed list is chronologically sorted');

  // ── 2. The engine-unavailable environment (the actual regression) ────
  // Build a copy of the REAL source with the astronomy-engine import
  // stripped, exactly as the browser-inlined bundle is produced, and load
  // it. Relative imports still resolve because the copy is written beside
  // the original.
  const src = fs.readFileSync(SERVICE_PATH, 'utf8');
  const stripped = src.split('\n')
    .filter(line => !(/^\s*import\b/.test(line) && /from\s+['"]astronomy-engine['"]/.test(line)))
    .join('\n');
  assert.ok(!/^\s*import\b.*from ['"]astronomy-engine['"]/m.test(stripped),
    'the astronomy-engine import was stripped from the inlined copy');

  const tmpPath = path.join(__dirname, '.tmp-astro-no-engine.mjs');
  fs.writeFileSync(tmpPath, stripped);
  try {
    const noEngine = await import('./' + path.basename(tmpPath));

    // Sanity: with no engine symbols in scope the guard must be false —
    // otherwise this test would not be exercising the guarded branch.
    assert.ok(!noEngine.computeRealUpcomingEvents(start, 180).some(e => e.type === 'eclipse'),
      'engine-gated event types are absent in the stripped copy (guard is tripped)');

    const engineLess = noEngine.computeRealUpcomingEvents(start, 180);
    const engineLessNames = engineLess.map(e => e.name);
    assert.ok(engineLessNames.includes('Meteor Shower: Orionids'),
      'REGRESSION: showers survive with astronomy-engine unavailable');
    assert.ok(engineLessNames.includes('Meteor Shower: Geminids'),
      'REGRESSION: the December shower survives too');
    assert.ok(engineLess.every(e => e.type === 'meteor'),
      'with the engine gone the almanac is the entire computed list');

    // Same invariant through the merged path fetchEvents() uses.
    assert.ok(noEngine.computeMeteorShowerEvents(start, 180).length >= 3,
      'almanac reachable from the engine-less module');
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }
  assert.ok(!fs.existsSync(tmpPath), 'temporary stripped copy cleaned up');

  console.log('AstroEventsMeteorShower.tests.js — all assertions passed');
})().catch((err) => {
  console.error('AstroEventsMeteorShower.tests.js FAILED:', err && err.message ? err.message : err);
  process.exit(1);
});