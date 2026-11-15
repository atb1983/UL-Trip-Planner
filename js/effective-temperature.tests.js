/**
 * effective-temperature.tests.js — contract tests for the effective-temperature
 * engine. Run: node js/effective-temperature.tests.js
 *
 * The assertions are behavioural, not coefficient snapshots: calm air adds no
 * wind chill, stronger wind never warms, an absent input contributes nothing
 * (and says so), and the bounded result stays in a defensible envelope.
 */

'use strict';

const assert = require('node:assert/strict');
const { effectiveTemperature, effectiveForSlot, thermalBand, requiredClo } =
  require('./effective-temperature.mjs');

let passed = 0;
const failures = [];

function t(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(name + ': ' + err.message);
    console.error('  ✗ ' + name + ' — ' + err.message);
  }
}

const BASE = { tempC: 10, humidityPct: 55, cloudPct: 0, windKmh: 0, uvi: null };

// ── Wind ─────────────────────────────────────────────────────────────────
t('calm air carries no wind penalty (the spec charged ~1.9 °C for walking)', () => {
  const r = effectiveTemperature({ ...BASE });
  assert.equal(r.deltas.windC, 0);
  assert.equal(r.effectiveC, 10);
});

t('wind cools, and stronger wind never warms', () => {
  const light = effectiveTemperature({ ...BASE, windKmh: 10 });
  const strong = effectiveTemperature({ ...BASE, windKmh: 40 });
  assert.ok(light.deltas.windC < 0, 'light wind is a penalty');
  assert.ok(strong.deltas.windC < light.deltas.windC, 'stronger wind is a bigger penalty');
  assert.ok(strong.deltas.windC >= -8, 'the wind penalty is bounded');
});

t('gusts widen the penalty beyond the sustained speed', () => {
  const sustained = effectiveTemperature({ ...BASE, windKmh: 20 });
  const gusty = effectiveTemperature({ ...BASE, windKmh: 20, gustKmh: 45 });
  assert.ok(gusty.deltas.windC < sustained.deltas.windC, 'a gusty hour reads colder');
});

t('terrain exposure changes the same wind', () => {
  const forest = effectiveTemperature({ ...BASE, windKmh: 25, terrain: 'forest' });
  const ridge = effectiveTemperature({ ...BASE, windKmh: 25, terrain: 'ridge' });
  assert.ok(ridge.deltas.windC < forest.deltas.windC, 'a ridge is windier than a forest');
});

t('a stated wind speed always marks the wind term available', () => {
  const r = effectiveTemperature({ ...BASE });
  assert.equal(r.available.wind, true);
});

// ── Solar ────────────────────────────────────────────────────────────────
t('no UVI statement means no solar gain claimed', () => {
  const r = effectiveTemperature({ ...BASE, uvi: null });
  assert.equal(r.deltas.solarC, 0);
  assert.equal(r.available.solar, false, 'unavailable solar is reported, not assumed');
});

t('summer sun warms; clouds attenuate it; night removes it', () => {
  const clear = effectiveTemperature({ ...BASE, uvi: 9 });
  const overcast = effectiveTemperature({ ...BASE, uvi: 9, cloudPct: 100 });
  const night = effectiveTemperature({ ...BASE, uvi: 9, isNight: true });
  assert.ok(clear.deltas.solarC > 3, 'clear high sun is a real gain');
  assert.ok(clear.deltas.solarC <= 6, 'the gain is capped');
  assert.ok(overcast.deltas.solarC < clear.deltas.solarC, 'cloud cover attenuates');
  assert.equal(night.deltas.solarC, 0, 'no sun at night, whatever the UVI field says');
  assert.equal(night.available.solar, false);
});

t('winter sun is weak because UVI states it is weak', () => {
  const winter = effectiveTemperature({ ...BASE, uvi: 1 });
  const summer = effectiveTemperature({ ...BASE, uvi: 10 });
  assert.ok(winter.deltas.solarC < summer.deltas.solarC);
  assert.ok(winter.deltas.solarC < 1, 'a low sun is under 1 °C of gain');
});

// ── Ground / trajectory ──────────────────────────────────────────────────
t('ground memory follows the stated mean, with a sign and a cap', () => {
  const warmGround = effectiveTemperature({ ...BASE, meanTempC: 25 });
  const coldGround = effectiveTemperature({ ...BASE, meanTempC: 2 });
  assert.ok(warmGround.deltas.groundC > 0, 'a baked surface warms the reading');
  assert.ok(coldGround.deltas.groundC < 0, 'a cold sink chills the reading');
  assert.ok(Math.abs(coldGround.deltas.groundC) <= 2.5, 'the correction is bounded');
  assert.equal(effectiveTemperature({ ...BASE }).available.ground, false);
});

t('trajectory nudges toward the next reading, capped', () => {
  const warming = effectiveTemperature({ ...BASE, nextTempC: 18 });
  const cooling = effectiveTemperature({ ...BASE, nextTempC: 2 });
  const extreme = effectiveTemperature({ ...BASE, nextTempC: 40 });
  assert.ok(warming.deltas.trajectoryC > 0 && cooling.deltas.trajectoryC < 0);
  assert.ok(extreme.deltas.trajectoryC <= 3, 'one hot hour cannot dress a trip for summer');
  assert.equal(effectiveTemperature({ ...BASE }).available.trajectory, false);
});

// ── Humidity ─────────────────────────────────────────────────────────────
t('damp cold air chills; dry cold air does NOT warm', () => {
  const damp = effectiveTemperature({ ...BASE, tempC: 5, humidityPct: 95 });
  const dry = effectiveTemperature({ ...BASE, tempC: 5, humidityPct: 25 });
  assert.ok(damp.deltas.humidityC < 0, 'damp cold conducts heat away');
  assert.equal(dry.deltas.humidityC, 0, 'dry cold is not turned into warmth');
  assert.ok(damp.deltas.humidityC >= -2, 'the damp-chill term is bounded');
});

t('humid heat adds a bounded amount; dry heat adds none', () => {
  const humid = effectiveTemperature({ ...BASE, tempC: 32, humidityPct: 90 });
  const arid = effectiveTemperature({ ...BASE, tempC: 32, humidityPct: 20 });
  assert.ok(humid.deltas.humidityC > 0);
  assert.ok(humid.deltas.humidityC <= 5);
  assert.equal(arid.deltas.humidityC, 0);
});

t('room-temperature humidity is neutral in both directions', () => {
  const r = effectiveTemperature({ ...BASE, tempC: 16, humidityPct: 100 });
  assert.equal(r.deltas.humidityC, 0, 'no humidity term between 15 and 18 °C');
});

// ── Terrain / elevation / wetness ────────────────────────────────────────
t('clear rural nights lose heat; cloudy ones do not claim it', () => {
  const clear = effectiveTemperature({ ...BASE, isNight: true, cloudPct: 10, terrain: 'open' });
  const cloudy = effectiveTemperature({ ...BASE, isNight: true, cloudPct: 90, terrain: 'open' });
  const urban = effectiveTemperature({ ...BASE, isNight: true, cloudPct: 10, terrain: 'urban' });
  assert.ok(clear.deltas.terrainC < 0);
  assert.equal(cloudy.deltas.terrainC, 0, 'cloud cover traps the outgoing radiation');
  assert.equal(urban.deltas.terrainC, 0, 'the urban heat island keeps its warmth');
});

t('elevation applies the standard lapse rate above the reference', () => {
  const high = effectiveTemperature({ ...BASE, elevationM: 1500, elevationRefM: 500 });
  assert.ok(high.deltas.terrainC < 0);
  assert.ok(Math.abs(high.deltas.terrainC + 6.5) < 0.2, '1000 m ≈ −6.5 °C');
});

t('rain chills a cool hour by a bounded amount', () => {
  const wet = effectiveTemperature({ ...BASE, tempC: 8, precipMm: 4 });
  const warmWet = effectiveTemperature({ ...BASE, tempC: 26, precipMm: 4 });
  assert.ok(wet.deltas.wetC < 0);
  assert.ok(wet.deltas.wetC >= -1.5);
  assert.equal(warmWet.deltas.wetC, 0, 'warm rain is not dressed as a cold hazard');
});

// ── Bounds, shape, bands, clo ────────────────────────────────────────────
t('the result stays in an envelope around the air and apparent temperature', () => {
  const r = effectiveTemperature({
    tempC: 10, feelsLikeC: 10, windKmh: 90, humidityPct: 100,
    uvi: 11, cloudPct: 0, meanTempC: -20, nextTempC: -20,
    elevationM: 4000, elevationRefM: 0, precipMm: 20,
  });
  assert.ok(r.effectiveC >= 10 - 12, 'never below −12 of the stated air');
  assert.ok(r.effectiveC <= 10 + 8, 'never above +8 of the stated air');
});

t('a missing temperature fails closed instead of inventing one', () => {
  const r = effectiveTemperature({ windKmh: 30, humidityPct: 90 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-temperature');
  assert.equal(r.effectiveC, null);
});

t('terms sum to the reported effective temperature', () => {
  const r = effectiveTemperature({
    tempC: 6, windKmh: 18, humidityPct: 85, cloudPct: 20,
    uvi: 3, nextTempC: 9, meanTempC: 3, terrain: 'open', isNight: false,
  });
  const d = r.deltas;
  const sum = 6 + d.windC + d.solarC + d.groundC + d.humidityC
    + d.trajectoryC + d.terrainC + d.wetC;
  assert.ok(Math.abs(sum - r.effectiveC) < 0.11, `terms (${sum}) match effective (${r.effectiveC})`);
});

t('bands use the gear engine’s own thresholds', () => {
  assert.equal(thermalBand(-1), 'critical-cold');
  assert.equal(thermalBand(5), 'cold');
  assert.equal(thermalBand(14), 'mild');
  assert.equal(thermalBand(22), 'warm');
  assert.equal(thermalBand(31), 'hot');
  assert.equal(thermalBand(null), 'unknown');
});

t('clo is a bounded estimate that falls as the air warms', () => {
  const cold = requiredClo(-5, 3);
  const mild = requiredClo(15, 3);
  assert.ok(cold > mild, 'colder air needs more insulation');
  assert.ok(cold <= 3 && mild >= 0.1, 'the estimate is clamped to wearable clo');
  assert.equal(requiredClo(null, 3), null);
});

t('the slot adapter reads the provider shape and the next slot', () => {
  const r = effectiveForSlot(
    { temp: 9, feel: '7°C', wind: 20, gust: 30, humidity: 80, clouds: 10, uvi: 2, precipMm: 0 },
    { temp: 12 },
  );
  assert.equal(r.ok, true);
  assert.equal(r.available.wind, true);
  assert.equal(r.available.trajectory, true);
  assert.ok(r.effectiveC !== 9, 'the slot correction was applied');
});

t('the slot adapter tolerates a missing slot', () => {
  assert.equal(effectiveForSlot(null), null);
});

// ── Solar elevation, ground history, acclimatization ───────────────────
const { solarElevationDeg, tripEnvelope } = require('./effective-temperature.mjs');

t('solar elevation is high at noon, negative at midnight, null without coords', () => {
  const noon = Date.UTC(2026, 5, 21, 12, 0, 0);
  const midnight = Date.UTC(2026, 5, 21, 0, 0, 0);
  assert.ok(solarElevationDeg(noon, 0, 0) > 60, 'equator June noon is high');
  assert.ok(solarElevationDeg(midnight, 0, 0) < 0, 'midnight sun is below the horizon');
  assert.equal(solarElevationDeg(noon, null, 0), null);
  assert.equal(solarElevationDeg(NaN, 0, 0), null);
});

t('solar gain is modelled from elevation when no UVI is stated', () => {
  const noon = Date.UTC(2026, 6, 1, 12, 0, 0);
  const r = effectiveTemperature({
    tempC: 20, latDeg: 40, lonDeg: -3, dateMs: noon, cloudPct: 0, uvi: null,
  });
  assert.equal(r.available.solar, true);
  assert.equal(r.solarSource, 'elevation');
  assert.ok(r.deltas.solarC > 1, 'midday summer sun is a real gain');
  const night = effectiveTemperature({
    tempC: 20, latDeg: 40, lonDeg: -3, dateMs: Date.UTC(2026, 6, 1, 0, 5, 0), cloudPct: 0, uvi: null,
  });
  assert.equal(night.deltas.solarC, 0, 'no sun at night even without an isNight flag');
  assert.equal(night.available.solar, false, 'and the term is reported unavailable');
});

t('a stated 48-hour mean wins over the day mean and says so', () => {
  const r = effectiveTemperature({ ...BASE, mean48hTempC: 30, meanTempC: 10 });
  assert.equal(r.groundSource, '48h');
  assert.ok(r.deltas.groundC > 0, 'a warm 48h surface reads warm');
  const dayOnly = effectiveTemperature({ ...BASE, meanTempC: 2 });
  assert.equal(dayOnly.groundSource, 'day');
  assert.ok(dayOnly.deltas.groundC < 0);
});

t('cold-season acclimatization biases colder; warm-season claims nothing', () => {
  const winter = effectiveTemperature({ ...BASE, mean14dTempC: 2 });
  const summer = effectiveTemperature({ ...BASE, mean14dTempC: 24 });
  assert.equal(winter.available.acclimation, true);
  assert.ok(winter.deltas.acclimationC < 0, 'after two cold weeks the same air reads colder');
  assert.ok(winter.deltas.acclimationC >= -1.2, 'bounded');
  assert.equal(summer.deltas.acclimationC, 0, 'no "summer feels warmer" claim');
  assert.equal(effectiveTemperature({ ...BASE }).available.acclimation, false);
});

t('the envelope reports min, max, spread and the layering stage', () => {
  const single = tripEnvelope([{ temp: 12, wind: 0, humidity: 50 }]);
  assert.equal(single.ok, true);
  assert.equal(single.minC, 12);
  assert.equal(single.stages, 'single');
  // The first slot is nudged toward the next reading (the trajectory term), so
  // the stage is asserted, not a raw min that deliberately excludes it.
  const two = tripEnvelope([{ temp: 10, wind: 0 }, { temp: 18, wind: 0 }]);
  assert.equal(two.stages, 'two-stage');
  assert.ok(two.spreadC >= 5 && two.spreadC <= 11, 'two-stage spread sits in 5–11');
  const three = tripEnvelope([{ temp: 2, wind: 0 }, { temp: 24, wind: 0 }]);
  assert.equal(three.stages, 'three-stage');
  assert.ok(three.spreadC > 11, 'three-stage spread exceeds 11');
});

t('the envelope asks camp for more insulation than moving', () => {
  const env = tripEnvelope([
    { temp: 8, wind: 0, phase: 'moving' },
    { temp: 8, wind: 0, phase: 'camp' },
  ]);
  assert.ok(env.requiredClo.camp > env.requiredClo.moving,
    'standing in camp needs more clo than walking');
});

t('an empty envelope fails closed', () => {
  const env = tripEnvelope([]);
  assert.equal(env.ok, false);
  assert.equal(env.reason, 'no-usable-slots');
  assert.equal(env.minC, null);
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
