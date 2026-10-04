/**
 * CelestialCatalogue.tests.js — shared constellation/grade/sun-time contract.
 * ==========================================================================
 * Pins the single source of truth consumed by CelestialWidget.mjs and
 * CelestialFullWidget.mjs:
 *
 *   - every name used by a month entry exists in the catalogue (the exact
 *     bug class that motivated the module: a missed entry silently fell
 *     through to a generic icon in one of the two copies);
 *   - month → names selection, including the invalid-date default;
 *   - grade bands + CSS class + colour token;
 *   - provider time normalisation to the card's 24h "HH:MM" contract;
 *   - resolveSunTimes(): real sky data wins, month table is the fallback.
 *
 * Run: node src/services/CelestialCatalogue.tests.js
 */

'use strict';

const assert = require('node:assert/strict');

async function run() {
  const { CelestialCatalogue: C } = await import('./CelestialCatalogue.mjs');

  // ── 1. Catalogue completeness ──────────────────────────────────────
  const names = new Set(C.CONSTELLATIONS.map((c) => c.name));
  for (let m = 0; m < 12; m++) {
    const row = C.CONSTELLATIONS_BY_MONTH[m];
    assert.equal(row.length, 4, 'month ' + m + ' lists four constellations');
    for (const n of row) {
      assert.ok(names.has(n), 'month ' + m + ' entry "' + n + '" exists in the catalogue');
    }
  }
  assert.equal(C.CONSTELLATIONS_BY_MONTH.length, 12, 'one entry per month');
  for (const c of C.CONSTELLATIONS) {
    assert.ok(c.icon, c.name + ' has an icon');
    assert.ok(typeof c.highlight === 'string' && c.highlight.length > 0, c.name + ' has a highlight');
  }

  // ── 2. constellationsForMonth ──────────────────────────────────────
  assert.deepEqual(C.constellationsForMonth(5), C.CONSTELLATIONS_BY_MONTH[5], 'June resolves directly');
  assert.deepEqual(C.constellationsForMonth(null), C.CONSTELLATIONS_BY_MONTH[5], 'null → default month');
  assert.deepEqual(C.constellationsForMonth(NaN), C.CONSTELLATIONS_BY_MONTH[5], 'NaN → default month');
  assert.deepEqual(C.constellationsForMonth(12), C.CONSTELLATIONS_BY_MONTH[5], 'out-of-range → default month');
  assert.deepEqual(C.constellationsForMonth(-1), C.CONSTELLATIONS_BY_MONTH[5], 'negative → default month');
  assert.equal(C.constellationsForMonth(0)[0], 'Orion', 'January opens with Orion');

  // ── 3. constByName ─────────────────────────────────────────────────
  const orion = C.constByName('Orion');
  assert.equal(orion.icon, '\uD83D\uDD2D', 'Orion icon from the catalogue');
  assert.equal(orion.highlight, 'Betelgeuse · Rigel', 'Orion highlight from the catalogue');
  const unknown = C.constByName('Neverland');
  assert.equal(unknown.name, 'Neverland', 'unknown name is echoed back');
  assert.ok(unknown.icon, 'unknown name still gets a safe icon');
  assert.equal(unknown.highlight, '', 'unknown name has no highlight');
  assert.ok(C.constByName('Bo\u00F6tes').icon, 'accented name resolves');

  // ── 4. Grade bands + colour tokens ─────────────────────────────────
  const bands = [
    [null, 'Unknown', 'unknown'],
    [0, 'Excellent', 'excellent'],
    [15, 'Excellent', 'excellent'],
    [16, 'Good', 'good'],
    [45, 'Good', 'good'],
    [46, 'Moonlit', 'moonlit'],
    [75, 'Moonlit', 'moonlit'],
    [76, 'Washed out', 'washed'],
    [100, 'Washed out', 'washed'],
  ];
  for (const [illum, label, cls] of bands) {
    const g = C.constGrade(illum);
    assert.equal(g.label, label, 'illumination ' + illum + ' → ' + label);
    assert.equal(g.cls, cls, 'illumination ' + illum + ' → cls ' + cls);
  }
  assert.equal(C.constGradeColor('excellent'), 'var(--success,#10b981)', 'excellent colour token');
  assert.equal(C.constGradeColor('good'), 'var(--text-accent,#22d3ee)', 'good colour token');
  assert.equal(C.constGradeColor('moonlit'), 'var(--warning,#f59e0b)', 'moonlit colour token');
  assert.equal(C.constGradeColor('washed'), 'var(--text-tertiary,#64748b)', 'washed colour token');
  assert.equal(C.constGradeColor('unknown'), 'var(--text-tertiary,#64748b)', 'unknown falls back to tertiary');

  // ── 5. to24h — provider strings → the card's 24h contract ──────────
  assert.equal(C.to24h('07:05'), '07:05', '24h passes through zero-padded');
  assert.equal(C.to24h('7:05'), '07:05', '24h without leading zero is padded');
  assert.equal(C.to24h('7:05 AM'), '07:05', 'AM normalised');
  assert.equal(C.to24h('7:05 PM'), '19:05', 'PM normalised');
  assert.equal(C.to24h('12:00 AM'), '00:00', 'midnight normalised');
  assert.equal(C.to24h('12:30 PM'), '12:30', 'noon normalised');
  assert.equal(C.to24h('19:05 PM'), '19:05', 'already-24h PM is not double-shifted');
  assert.equal(C.to24h('nope'), null, 'unparseable → null');
  assert.equal(C.to24h('99:99'), null, 'out-of-range → null');
  assert.equal(C.to24h(null), null, 'null → null');
  assert.equal(C.to24h(undefined), null, 'undefined → null');

  // ── 6. sunTimesForMonth ────────────────────────────────────────────
  for (let m = 0; m < 12; m++) {
    const t = C.sunTimesForMonth(m);
    assert.ok(/^\d{2}:\d{2}$/.test(t.sunrise), 'month ' + m + ' sunrise is HH:MM');
    assert.ok(/^\d{2}:\d{2}$/.test(t.sunset), 'month ' + m + ' sunset is HH:MM');
  }
  assert.deepEqual(C.sunTimesForMonth(5), { sunrise: '05:30', sunset: '19:30' }, 'June summer times');
  assert.deepEqual(C.sunTimesForMonth(11), { sunrise: '07:30', sunset: '16:45' }, 'December winter times');
  assert.deepEqual(C.sunTimesForMonth(99), C.sunTimesForMonth(5), 'invalid month → default month');

  // ── 7. resolveSunTimes — fallback path (no window/AstroSkyPayload) ──
  assert.equal(typeof window, 'undefined', 'precondition: no window in node');
  const fromString = C.resolveSunTimes('2026-12-25');
  assert.deepEqual(
    { sunrise: fromString.sunrise, sunset: fromString.sunset },
    { sunrise: '07:30', sunset: '16:45' },
    'string trip date resolves the December fallback'
  );
  assert.equal(fromString.source, 'fallback', 'fallback source reported');
  const noDate = C.resolveSunTimes(null);
  assert.deepEqual(
    { sunrise: noDate.sunrise, sunset: noDate.sunset },
    { sunrise: '05:30', sunset: '19:30' },
    'missing date uses the neutral default month, not today'
  );
  assert.equal(C.resolveSunTimes(new Date('nonsense')).source, 'fallback', 'invalid date still resolves');

  // ── 8. resolveSunTimes — real data wins (same sources as the panel) ──
  try {
    // AstroSkyPayload is the browser-side owner of the sky payload. It used to
    // be window.AstroEventsService, which is server-only (Node child_process +
    // the bare `astronomy-engine` specifier) and so could never exist here.
    globalThis.window = {
      AstroSkyPayload: { sunTimes: () => ({ sunrise: '6:12 AM', sunset: '8:48 PM' }) },
    };
    const live = C.resolveSunTimes(new Date(2026, 5, 15));
    assert.equal(live.source, 'live', 'AstroSkyPayload payload is preferred');
    assert.equal(live.sunrise, '06:12', 'provider sunrise normalised to 24h');
    assert.equal(live.sunset, '20:48', 'provider sunset normalised to 24h');

    // Incomplete service payload falls through to the persisted payload.
    globalThis.window = {
      AstroSkyPayload: { sunTimes: () => ({ sunrise: '6:12 AM' }) },
      localStorage: { getItem: (k) => (k === 'td_astro_events_v3' ? JSON.stringify({ sunrise: '05:00', sunset: '21:00' }) : null) },
    };
    const persisted = C.resolveSunTimes(new Date(2026, 5, 15));
    assert.equal(persisted.source, 'live', 'persisted payload is used when the sky payload is incomplete');
    assert.equal(persisted.sunrise, '05:00', 'persisted sunrise used');

    // Garbage payloads must not break the card.
    globalThis.window = {
      AstroSkyPayload: { sunTimes: () => ({ sunrise: 'nope', sunset: 'nope' }) },
      localStorage: { getItem: () => '{not json' },
    };
    assert.equal(C.resolveSunTimes(new Date(2026, 5, 15)).source, 'fallback', 'garbage payload → fallback');
  } finally {
    delete globalThis.window;
  }

  console.log('CelestialCatalogue.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('CelestialCatalogue.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
