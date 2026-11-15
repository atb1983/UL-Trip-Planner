/**
 * effective-temperature.mjs — a seasonally-aware "what does this air feel like
 * on a body in motion" reading, built from the weather fields our providers
 * actually carry.
 * ==========================================================================
 *
 * WHY THIS EXISTS: OpenWeather's `feels_like` is a Steadman apparent
 * temperature — air, humidity and wind. It knows nothing about sun angle, a
 * ground surface that is still cold from last night, or the fact that a 10 °C
 * summer dawn is about to become 18 °C while a 10 °C winter afternoon is about
 * to fall below freezing. A packing list built on it therefore treats those two
 * 10 °C moments as identical, which is the complaint this engine answers.
 *
 * WHAT IT IS NOT: a replacement for `feels_like`, and not a certified ISO 11079
 * IREQ calculation. Every term is a bounded correction with a stated input; a
 * term whose input is missing contributes ZERO and is reported in
 * `available`, never guessed. That rule is the difference between "we modelled
 * the sun" and "we assumed a sun".
 *
 * TWO CORRECTIONS TO THE SOURCE SPEC (kept deliberately, with the reason):
 *
 *   1. WIND starts from zero at calm. The spec's `1.6 * (k*v + v_move)^0.6`
 *      charges ~1.9 °C at 0 km/h just for walking at 1.4 m/s, so a still,
 *      mild morning reads colder than the air. Convective loss from movement
 *      is real but it is not wind chill, and it must not masquerade as one.
 *      The wind term is therefore rebaselined to 0 at calm and capped at 8 °C.
 *
 *   2. HUMIDITY never warms COLD air. The spec's `-0.04 * (RH - 50)` turns a
 *      dry 5 °C afternoon into a warmer one, which is backwards: dry cold air
 *      still conducts heat away. The cold branch only ADDS chill above 60 % RH
 *      (damp air conducts better); the warm branch is a small, capped
 *      humid-heat addition.
 *
 * The trajectory term is also capped (the spec's 0.35 weight on a 2-hour
 * forecast is a damped nudge, not a trend forecast) so one warm hour cannot
 * dress a trip for summer.
 *
 * Inputs are the SHAPE OUR PROVIDERS PRODUCE (weather-providers/*.mjs):
 *   tempC, feelsLikeC, windKmh, gustKmh, humidityPct, cloudPct, uvi,
 *   precipMm, elevationM, elevationRefM, terrain, isNight, nextTempC,
 *   meanTempC, met.
 * `uvi` is null on OpenWeather 2.5 (only One Call states it) — the solar term
 * then reports unavailable rather than assuming a clear sky.
 *
 * Usage:
 *   import { effectiveTemperature } from './effective-temperature.mjs';
 *   const t = effectiveTemperature({ tempC: 10, windKmh: 12, humidityPct: 80,
 *     cloudPct: 20, uvi: 4, nextTempC: 16, terrain: 'open', isNight: false });
 *   t.effectiveC  // bounded, explained
 */

'use strict';

export const EFFECTIVE_TEMPERATURE_VERSION = '1.0.0';

/** Wind exposure per terrain. A forest is sheltered, a ridge is not. */
export const TERRAIN_WIND_FACTOR = {
  urban: 0.75,
  forest: 0.60,
  open: 1.15,
  // Aliases the call sites already use in prose.
  open_countryside: 1.15,
  suburban: 0.85,
  ridge: 1.25,
};

function _num(v) {
  if (v == null || v === '') return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}

function _clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function _round1(v) {
  return Math.round(v * 10) / 10;
}

/**
 * Thermal band, using the gear optimizer's own vocabulary
 * (`fixtures/gear-optimizer-engine.json5` → thermal.criticalLowFeelC 0,
 * thermal.advisoryLowFeelC 10, thermal.hotTempC 30).
 */
export function thermalBand(effectiveC) {
  if (effectiveC == null || !isFinite(effectiveC)) return 'unknown';
  if (effectiveC < 0) return 'critical-cold';
  if (effectiveC < 10) return 'cold';
  if (effectiveC < 18) return 'mild';
  if (effectiveC < 30) return 'warm';
  return 'hot';
}

/**
 * Steady-state required clothing insulation, IREQ-shaped:
 *   I = (33 - T_eff) / (0.155 · M) - 0.1
 * where 33 °C is the clothed-skin target, 0.155 converts clo to m²K/W, M is
 * metabolic heat production in W/m² (1 MET ≈ 58.15 W/m²) and the 0.1 clo
 * subtracts the boundary air layer.
 *
 * It is an ESTIMATE, clamped to the range clothing actually provides, and is
 * labelled as such in the result. It is deliberately not used to pick a layer
 * here: the gear ladder is banded on temperature and re-basing it is a product
 * decision, not a unit conversion.
 */
export function requiredClo(effectiveC, met) {
  if (effectiveC == null || !isFinite(effectiveC)) return null;
  var m = _num(met);
  if (m == null || m <= 0) m = 2.5;
  var watts = m * 58.15;
  var clo = ((33 - effectiveC) / (0.155 * watts)) - 0.1;
  return _round1(_clamp(clo, 0.1, 3.0)) / 1;
}

/**
 * Compute the effective temperature and its explained terms.
 *
 * @returns {{
 *   ok: boolean, reason?: string,
 *   effectiveC: number|null, rawC: number|null, feelC: number|null,
 *   deltas: { windC:number, solarC:number, groundC:number, humidityC:number,
 *             trajectoryC:number, terrainC:number, wetC:number },
 *   available: { wind:boolean, solar:boolean, ground:boolean, humidity:boolean,
 *                trajectory:boolean, terrain:boolean, elevation:boolean, wet:boolean },
 *   band: string, requiredClo: number|null, cloEstimate: boolean
 * }}
 */
export function effectiveTemperature(input, opts) {
  input = input || {};
  opts = opts || {};
  var raw = _num(input.tempC);
  if (raw == null) {
    return {
      ok: false,
      reason: 'no-temperature',
      effectiveC: null,
      rawC: null,
      feelC: _num(input.feelsLikeC),
      deltas: _zeroDeltas(),
      available: _zeroAvailable(),
      band: 'unknown',
      requiredClo: null,
      cloEstimate: true,
    };
  }

  var feel = _num(input.feelsLikeC);
  var windKmh = _num(input.windKmh);
  var gustKmh = _num(input.gustKmh);
  var humidity = _num(input.humidityPct);
  var cloud = _num(input.cloudPct);
  var uvi = _num(input.uvi);
  var precip = _num(input.precipMm);
  var next = _num(input.nextTempC);
  var mean = _num(input.meanTempC);
  var elevation = _num(input.elevationM);
  var elevationRef = _num(input.elevationRefM);
  var terrainKey = String(input.terrain || opts.terrain || 'urban');
  var isNight = !!input.isNight;

  var available = _zeroAvailable();
  var deltas = _zeroDeltas();

  // ── Wind: sustained + gust, terrain exposure, zero at calm ──────────────
  if (windKmh != null) {
    available.wind = true;
    var gust = gustKmh != null ? gustKmh : windKmh;
    var blendedKmh = (0.7 * windKmh) + (0.3 * gust);
    var terrainFactor = TERRAIN_WIND_FACTOR[terrainKey] != null
      ? TERRAIN_WIND_FACTOR[terrainKey] : TERRAIN_WIND_FACTOR.urban;
    var exposedMs = Math.max(0, (blendedKmh * terrainFactor) / 3.6);
    // Rebased so a calm reading is 0 °C of wind chill (see header note 1).
    var windPenalty = 1.6 * Math.pow(exposedMs, 0.6);
    // `|| 0` folds the negative zero a calm reading would otherwise produce.
    deltas.windC = (-_round1(_clamp(windPenalty, 0, 8))) || 0;
  }

  // ── Solar: only from a STATED UV index, only in daylight ───────────────
  if (uvi != null && uvi > 0 && !isNight) {
    available.solar = true;
    var clouds = cloud != null ? _clamp(cloud, 0, 100) : 0;
    var clearSky = _clamp(uvi * 95, 0, 1000);
    var transmitted = clearSky * (1 - 0.85 * (clouds / 100));
    // 0.006 °C per W/m² keeps full summer sun near +6 °C, not +8.
    deltas.solarC = _round1(_clamp(0.006 * transmitted, 0, 6));
  }

  // ── Ground thermal memory: a stated mean, not an invented one ──────────
  if (mean != null) {
    available.ground = true;
    deltas.groundC = _round1(_clamp(0.15 * (mean - raw), -2.5, 2.5));
  }

  // ── Humidity: damp chill in the cold, humid heat in the warm ───────────
  if (humidity != null) {
    available.humidity = true;
    var rh = _clamp(humidity, 0, 100);
    if (raw < 15) {
      // Dry cold air does NOT warm: only excess moisture adds conduction.
      deltas.humidityC = rh > 60 ? -_round1(_clamp(0.03 * (rh - 60), 0, 2)) : 0;
    } else if (raw >= 18) {
      var warmth = _clamp((raw - 18) / 10, 0, 1);
      deltas.humidityC = rh > 40 ? _round1(_clamp(0.06 * (rh - 40) * warmth, 0, 5)) : 0;
    }
  }

  // ── Trajectory: a damped nudge from the next 2-hour reading ────────────
  if (next != null) {
    available.trajectory = true;
    deltas.trajectoryC = _round1(_clamp(0.35 * (next - raw), -3, 3));
  }

  // ── Terrain: rural radiative cooling + elevation lapse ─────────────────
  if (isNight && (terrainKey === 'open' || terrainKey === 'open_countryside' || terrainKey === 'ridge')) {
    var nightClouds = cloud != null ? cloud : 100; // unknown cloud → assume cover, add nothing
    if (nightClouds < 40) {
      available.terrain = true;
      deltas.terrainC = -1.5;
    }
  }
  if (elevation != null) {
    available.elevation = true;
    var ref = elevationRef != null ? elevationRef : 0;
    var lapse = -0.0065 * (elevation - ref);
    deltas.terrainC = _round1(_clamp(deltas.terrainC + lapse, -12, 12));
  }

  // ── Wetness: water on the skin/clothing conducts heat away ─────────────
  if (precip != null && precip > 0 && raw < 18) {
    available.wet = true;
    deltas.wetC = -_round1(_clamp(0.4 + (0.1 * precip), 0, 1.5));
  }

  var total = raw + deltas.windC + deltas.solarC + deltas.groundC
    + deltas.humidityC + deltas.trajectoryC + deltas.terrainC + deltas.wetC;

  // The correction must never pretend to know more than the air did: keep the
  // result inside a physically defensible envelope around the stated air temp
  // and the provider's own apparent temperature.
  var lower = raw - 12;
  var upper = raw + 8;
  if (feel != null) {
    lower = Math.min(lower, feel - 1);
    upper = Math.max(upper, feel + 1);
  }
  total = _clamp(total, lower, upper);

  return {
    ok: true,
    effectiveC: _round1(total),
    rawC: _round1(raw),
    feelC: feel == null ? null : _round1(feel),
    deltas: deltas,
    available: available,
    band: thermalBand(_round1(total)),
    requiredClo: requiredClo(_round1(total), input.met),
    cloEstimate: true,
  };
}

function _zeroDeltas() {
  return {
    windC: 0, solarC: 0, groundC: 0, humidityC: 0,
    trajectoryC: 0, terrainC: 0, wetC: 0,
  };
}

function _zeroAvailable() {
  return {
    wind: false, solar: false, ground: false, humidity: false,
    trajectory: false, terrain: false, elevation: false, wet: false,
  };
}

/** The per-slot adapter the weather pipeline uses. Missing fields stay 0. */
export function effectiveForSlot(slot, nextSlot, opts) {
  if (!slot || typeof slot !== 'object') return null;
  var nextTemp = null;
  if (nextSlot && typeof nextSlot === 'object') {
    nextTemp = _num(nextSlot.temp);
  } else if (slot.nextTempC != null) {
    nextTemp = _num(slot.nextTempC);
  }
  return effectiveTemperature({
    tempC: slot.temp,
    feelsLikeC: slot.feelsC != null ? slot.feelsC : slot.feel,
    windKmh: slot.wind,
    gustKmh: slot.gust,
    humidityPct: slot.humidity,
    cloudPct: slot.clouds,
    uvi: slot.uvi,
    precipMm: slot.precipMm,
    meanTempC: slot.meanTempC,
    elevationM: slot.elevationM,
    elevationRefM: slot.elevationRefM,
    terrain: slot.terrain || (opts && opts.terrain),
    isNight: slot.isNight != null ? slot.isNight : (opts && opts.isNight),
    met: slot.met != null ? slot.met : (opts && opts.met),
    nextTempC: nextTemp,
  }, opts);
}

if (typeof window !== 'undefined') {
  window.EffectiveTemperature = {
    version: EFFECTIVE_TEMPERATURE_VERSION,
    compute: effectiveTemperature,
    forSlot: effectiveForSlot,
    thermalBand: thermalBand,
    requiredClo: requiredClo,
  };
}

export default {
  EFFECTIVE_TEMPERATURE_VERSION,
  effectiveTemperature,
  effectiveForSlot,
  thermalBand,
  requiredClo,
  TERRAIN_WIND_FACTOR,
};
