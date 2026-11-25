import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import {
  TripOpportunityEngine,
  normalizeActivity,
  bandForTemp,
  evaluateOpportunities,
  findOpportunityWindow,
  getDesignerOpportunityPreview
} from './TripOpportunityEngine.mjs';

test('normalizeActivity maps common activities to canonical IDs', () => {
  assert.equal(normalizeActivity('Trail Running').id, 'run');
  assert.equal(normalizeActivity('run').id, 'run');
  assert.equal(normalizeActivity('Bikepacking').id, 'cycle');
  assert.equal(normalizeActivity('cycling').id, 'cycle');
  assert.equal(normalizeActivity('Hiking 🏔️').id, 'hike');
  assert.equal(normalizeActivity('walk').id, 'walk');
  assert.equal(normalizeActivity('unknown').id, 'walk');
});

test('bandForTemp maps temperatures to canonical 8 bands', () => {
  assert.equal(bandForTemp(-6), 'lt0');
  assert.equal(bandForTemp(-2), 'range0_2');
  assert.equal(bandForTemp(1), 'range2_5');
  assert.equal(bandForTemp(4), 'range2_5');
  assert.equal(bandForTemp(7), 'range5_8');
  assert.equal(bandForTemp(10), 'range8_12');
  assert.equal(bandForTemp(14), 'range12_15');
  assert.equal(bandForTemp(16), 'range12_15');
  assert.equal(bandForTemp(22), 'gt18');
});

test('evaluateOpportunities discovers prime aerobic window for running in crisp weather', () => {
  const draft = { activity: 'run' };
  const weather = { current: { temp: 8, feel: 7, wind: 10, rain: 0 } };
  const opps = evaluateOpportunities(draft, weather);

  assert.ok(opps.length > 0);
  const prime = opps.find(o => o.id === 'opp_prime_aerobic');
  assert.ok(prime, 'prime aerobic opportunity should be present');
  assert.equal(prime.valuation, 'excellent');
  assert.match(prime.title, /aerobic/i);
  assert.equal(prime.badge, 'Prime Conditions');
  assert.equal(prime.windowLabel, null, 'no hourly data → no best-window label');
});

test('evaluateOpportunities flags tactical shift for running in high heat', () => {
  const draft = { activity: 'run' };
  const weather = { current: { temp: 28, feel: 29, tempMax: 29, uvi: 6 } };
  const opps = evaluateOpportunities(draft, weather);

  const heatShift = opps.find(o => o.id === 'opp_tactical_heat_shift');
  assert.ok(heatShift, 'tactical heat shift should be present');
  assert.equal(heatShift.valuation, 'careful');
  assert.equal(heatShift.type, 'tactical_shift');
});

test('evaluateOpportunities identifies optimal shaded walk (UV > 6 above 18°C)', () => {
  const draft = { activity: 'walk' };
  const weather = { current: { temp: 24, feel: 24, uvi: 7 } };
  const opps = evaluateOpportunities(draft, weather);

  const walkOpp = opps.find(o => o.id === 'opp_optimal_shaded_walk');
  assert.ok(walkOpp, 'optimal shaded walk opportunity should be present');
  assert.equal(walkOpp.valuation, 'good');
  assert.equal(walkOpp.badge, 'Optimal Window');
});

test('evaluateOpportunities does NOT fire shaded walk on moderate UV (≤ 6)', () => {
  const draft = { activity: 'walk' };
  const weather = { current: { temp: 22, feel: 22, uvi: 5 } };
  const opps = evaluateOpportunities(draft, weather);
  assert.ok(!opps.find(o => o.id === 'opp_optimal_shaded_walk'),
    'UV 5 + 22°C stays below the guide thresholds (UV > 6 or radiant ≥ 28°C)');
});

test('evaluateOpportunities surfaces dark sky stargazing on overnight new moon', () => {
  const draft = { activity: 'hike', durationHours: 24 };
  const weather = { current: { temp: 12, clouds: 10 } };
  const opts = { isCelestialEnabled: true, lunar: { illumination: 10 } };
  const opps = evaluateOpportunities(draft, weather, opts);

  const darkSky = opps.find(o => o.id === 'opp_dark_sky_stargazing');
  assert.ok(darkSky, 'dark sky opportunity should be present');
  assert.equal(darkSky.valuation, 'excellent');
});

test('durationDays drives overnight gating for celestial opportunities (designer draft shape)', () => {
  const draft = { activity: 'hike', startDate: '2026-08-20T08:00:00', durationDays: 2 };
  const weather = { current: { temp: 12, clouds: 10 } };
  const opts = { isCelestialEnabled: true, lunar: { illumination: 8 } };
  const opps = evaluateOpportunities(draft, weather, opts);
  assert.ok(opps.find(o => o.id === 'opp_dark_sky_stargazing'),
    'dark sky fires on a 2-day designer trip (durationDays × 24 ≥ 18h)');
});

test('evaluateOpportunities flags dog paw protection in direct sun', () => {
  const draft = { activity: 'walk', dogComing: true };
  const weather = { current: { temp: 27, tempMax: 28, uvi: 7 } };
  const opps = evaluateOpportunities(draft, weather);

  const dogOpp = opps.find(o => o.id === 'opp_paw_heat_protection');
  assert.ok(dogOpp, 'paw protection opportunity should be present');
  assert.equal(dogOpp.type, 'companion_advisory');
});

test('evaluateOpportunities escalates dog heat output bands by RealFeel', () => {
  const base = { activity: 'run', dogComing: true };

  const mod = evaluateOpportunities(base, { current: { temp: 15, feel: 17 } });
  const modOpp = mod.find(o => o.id === 'opp_dog_heat_moderate');
  assert.ok(modOpp, 'moderate band (RealFeel 16–20) present');
  assert.equal(modOpp.severity, 'low');

  const high = evaluateOpportunities(base, { current: { temp: 20, feel: 22, humidity: 75 } });
  const highOpp = high.find(o => o.id === 'opp_dog_heat_high');
  assert.ok(highOpp, 'high band (RealFeel 20–24) present');
  assert.equal(highOpp.severity, 'med');

  const danger = evaluateOpportunities(base, { current: { temp: 24, feel: 26 } });
  const dangerOpp = danger.find(o => o.id === 'opp_dog_heat_danger');
  assert.ok(dangerOpp, 'danger band (RealFeel > 24) present');
  assert.equal(dangerOpp.severity, 'high');
  assert.equal(dangerOpp.valuation, 'avoid');
});

test('evaluateOpportunities flags cold-and-wet trail for dogs', () => {
  const draft = { activity: 'walk', dogComing: true };
  const weather = { current: { temp: 4, rain: 20 } };
  const opps = evaluateOpportunities(draft, weather);
  assert.ok(opps.find(o => o.id === 'opp_dog_cold_wet'), 'cold/wet dog opportunity present');
});

test('evaluateOpportunities surfaces golden hour photo opportunity when the trip overlaps sunset-60min', () => {
  // Aug 20 → sine-model sunset ≈ 20:15 local; a 19:30 start overlaps.
  const draft = { activity: 'walk', startDate: '2026-08-20T19:30:00', durationDays: 0.3 };
  const weather = { current: { temp: 18, rain: 0 } };
  const opps = evaluateOpportunities(draft, weather);
  const gh = opps.find(o => o.id === 'opp_golden_hour');
  assert.ok(gh, 'golden hour opportunity present');
  assert.equal(gh.badge, 'Photo Opportunity');
});

// The advisory used to say "reach the viewpoints 45 minutes before local
// sunset" and never name a clock time, so the card gave advice the user could
// not act on (user report: "cool but we don't know when"). The window is the
// one the overlap test already computed: sunset−60min → sunset, clipped to the
// trip's own start.
test('golden hour states the clock window it was derived from', () => {
  const draft = { activity: 'walk', startDate: '2026-08-20T19:30:00', durationDays: 0.3 };
  const weather = { current: { temp: 18, rain: 0 } };
  const gh = evaluateOpportunities(draft, weather).find(o => o.id === 'opp_golden_hour');
  assert.ok(gh, 'golden hour opportunity present');
  const clock = ms => String(new Date(ms).getHours()).padStart(2, '0') + ':' +
    String(new Date(ms).getMinutes()).padStart(2, '0');
  // Both ends are real clock times, and the title carries them.
  assert.match(gh.title, /\d{2}:\d{2}\D+\d{2}:\d{2}/,
    'title states a from–to window: ' + gh.title);
  assert.equal(gh.windowFromMs, Math.max(new Date(draft.startDate).getTime(), gh.windowToMs - 60 * 60000),
    'window starts at the trip start when the trip starts inside the window');
  assert.ok(gh.windowToMs > gh.windowFromMs, 'window ends after it starts');
  assert.equal(gh.windowFromMs, new Date(draft.startDate).getTime(),
    'a 19:30 start inside the window is clipped to 19:30, not 19:15');
  assert.ok(gh.sub.includes(clock(gh.windowToMs)),
    'sub names the sunset the advice is measured against: ' + gh.sub);
});

test('evaluateOpportunities skips golden hour without a start date', () => {
  const opps = evaluateOpportunities({ activity: 'walk' }, { current: { temp: 18, rain: 0 } });
  assert.ok(!opps.find(o => o.id === 'opp_golden_hour'), 'no start date → no golden hour');
});

test('evaluateOpportunities flags balanced light on overcast diffuse conditions', () => {
  const draft = { activity: 'hike' };
  const weather = { current: { temp: 15, clouds: 85, rain: 0 } };
  const opps = evaluateOpportunities(draft, weather);
  const ov = opps.find(o => o.id === 'opp_overcast_diffuse');
  assert.ok(ov, 'overcast balanced-light opportunity present');
  assert.equal(ov.badge, 'Balanced Light');
});

test('evaluateOpportunities surfaces overnight shelter advisories', () => {
  const draft = { activity: 'hike', duration: 'overnight' };

  const windOpps = evaluateOpportunities(draft, { current: { temp: 10, wind: 35 } });
  assert.ok(windOpps.find(o => o.id === 'opp_shelter_wind'), 'high wind exposure advisory present');

  const condOpps = evaluateOpportunities(draft, { current: { temp: 12, humidity: 90, wind: 2 } });
  assert.ok(condOpps.find(o => o.id === 'opp_shelter_condensation'), 'condensation advisory present');

  const coldOpps = evaluateOpportunities(draft, { current: { temp: 4, tempMin: 2 } });
  assert.ok(coldOpps.find(o => o.id === 'opp_shelter_cold'), 'cold-night electronics advisory present');
});

test('shelter advisories do not fire on sub-day trips', () => {
  const draft = { activity: 'hike', startDate: '2026-08-20T08:00:00', durationDays: 0.2 };
  const opps = evaluateOpportunities(draft, { current: { temp: 10, wind: 40, humidity: 90, tempMin: 2 } });
  assert.ok(!opps.find(o => o.id === 'opp_shelter_wind'), 'no shelter wind on a 2–3h outing');
  assert.ok(!opps.find(o => o.id === 'opp_shelter_cold'), 'no shelter cold on a 2–3h outing');
});

test('findOpportunityWindow locates the best contiguous go-window from hourly slots', () => {
  const dayBase = new Date(2026, 7, 20, 0, 0, 0).getTime(); // local midnight (TZ-agnostic)
  const draft = { activity: 'run', startDate: '2026-08-20T06:00:00', durationDays: 0.5 };
  const weather = {
    current: { temp: 8, feel: 8 },
    days: [{
      dt: Math.floor(dayBase / 1000),
      hourly: [
        { dt: (dayBase + 6 * 3600000) / 1000, slot: { temp: 6, wind: 5, rain: 0 } },   // 06:00
        { dt: (dayBase + 7 * 3600000) / 1000, slot: { temp: 8, wind: 6, rain: 0 } },   // 07:00
        { dt: (dayBase + 8 * 3600000) / 1000, slot: { temp: 10, wind: 6, rain: 0 } },  // 08:00
        { dt: (dayBase + 9 * 3600000) / 1000, slot: { temp: 12, wind: 8, rain: 0 } },  // 09:00
        { dt: (dayBase + 10 * 3600000) / 1000, slot: { temp: 27, wind: 5, rain: 0 } }, // 10:00 hot → breaks the run
        { dt: (dayBase + 11 * 3600000) / 1000, slot: { temp: 28, wind: 5, rain: 0 } }  // 11:00 hot → breaks the run
      ]
    }]
  };
  const win = findOpportunityWindow(draft, weather);
  assert.ok(win, 'window found');
  assert.equal(win.label, '06:00 – 09:00', 'prime window is the 4 cool morning hours');
  assert.equal(win.startLabel, '06:00');
  assert.equal(win.endLabel, '09:00');

  // The prime opportunity carries the window for surfaces to render.
  const opps = evaluateOpportunities(draft, weather);
  const prime = opps.find(o => o.id === 'opp_prime_aerobic');
  assert.ok(prime, 'prime opportunity present');
  assert.equal(prime.windowLabel, '06:00 – 09:00', 'prime opportunity carries the best window');
});

test('findOpportunityWindow returns null without hourly data or a trip window', () => {
  assert.equal(findOpportunityWindow({ activity: 'run' }, { current: { temp: 8 } }), null);
  assert.equal(findOpportunityWindow({ activity: 'run', startDate: '2026-08-20T06:00:00' }, { current: { temp: 8 } }), null);
});

test('getDesignerOpportunityPreview provides concise preview for Trip Designer', () => {
  const state = { activity: 'run' };
  const weather = { current: { temp: 9, feel: 9, rain: 0 } };
  const preview = getDesignerOpportunityPreview(state, weather);

  assert.ok(preview);
  assert.equal(preview.badge, 'Prime Conditions');
  assert.equal(preview.isTacticalShift, false);
  assert.equal(preview.windowLabel, null);
});

test('engine copy falls back to English without a translation seam', () => {
  const opps = evaluateOpportunities({ activity: 'run' }, { current: { temp: 8, feel: 8, wind: 10, rain: 0 } });
  const prime = opps.find(o => o.id === 'opp_prime_aerobic');
  assert.equal(prime.title, 'Peak aerobic performance window');
  assert.equal(prime.sub.indexOf('Crisp 8°C air') !== -1, true, 'temp interpolated into fallback copy');
});

test('engine localizes copy and badges through window.globalT (ES)', () => {
  // The engine grades a trip through the shared resolver
  // (js/services/EffortGrade.mjs), so the sandbox gets the REAL service — not a
  // test double — before the engine source runs.
  const effortSrc = fs.readFileSync(path.join(__dirname, 'EffortGrade.mjs'), 'utf8')
    .replace(/^\s*export\s+/gm, '');
  const src = fs.readFileSync(path.join(__dirname, 'TripOpportunityEngine.mjs'), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const esDict = {
    'widget.insights.opp.badge.prime': 'Condiciones óptimas',
    'widget.insights.opp.primeAerobic': 'Ventana de rendimiento aeróbico óptimo',
    'widget.insights.opp.primeAerobicSub': 'El aire fresco a {temp} disipa el calor corporal durante el esfuerzo.'
  };
  const sandbox = {
    console,
    globalT: function (k) { return esDict[k] || null; },
    Units: { formatTemp: function (c) { return c + '°C'; } },
    localStorage: { getItem: function () { return null; } }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(effortSrc, sandbox, { filename: 'EffortGrade.mjs' });
  vm.runInContext(src, sandbox);

  const opps = sandbox.TripOpportunityEngine.evaluateOpportunities(
    { activity: 'run' },
    { current: { temp: 8, feel: 8, wind: 10, rain: 0 } }
  );
  const prime = opps.find(o => o.id === 'opp_prime_aerobic');
  assert.equal(prime.title, 'Ventana de rendimiento aeróbico óptimo');
  assert.equal(prime.badge, 'Condiciones óptimas');
  assert.ok(prime.sub.indexOf('El aire fresco a 8°C') !== -1, 'ES copy interpolated');
});