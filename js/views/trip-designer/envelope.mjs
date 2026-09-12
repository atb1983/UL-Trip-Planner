/* envelope.mjs — Trip Weather Envelope (see docs/trip-weather-envelope.md).
 * Decomposed TripDesigner helper: the trip's overall weather (coldest low,
 * warmest high, peak wind, hazards) rather than a forecast per waypoint.
 *
 * The unit of a reading is (point, day): a point on the route, at the day the
 * trip is actually there. Dense helper samples are spread evenly along the
 * route and kept anonymous; only points the user cares about (start, end, and
 * waypoints carrying a pointType) become named nodes.
 *
 * Pure functions only — no DOM, no network. The bounded fetch lives in
 * environment.mjs (tdEnvFetchTripEnvelope) because it needs the RPC cache.
 *
 * NOTE: top-level declarations are re-exposed onto globalThis by the test
 * bundler, so the private helpers carry a `_tdEnv` prefix to avoid colliding
 * with the other TripDesigner modules' short helper names.
 */

// Grid cell for dedupe (~0.25° ≈ 27 km). Close helpers collapse to one
// reading, so a 40-waypoint route never costs 40 forecast calls.
var TD_ENV_CELL_DEG = 0.25;
// Envelope samples (evenly spread along the route). A handful is enough to
// catch regional variation + the worst case; more would not change the range.
var TD_ENV_MAX_SAMPLES = 5;
// Named nodes (start + destination + typed POIs) — the per-place detail list.
var TD_ENV_MAX_NODES = 5;
// Fallback pace (km/h) when a trip has no usable duration to spread ETAs over.
var TD_ENV_DEFAULT_PACE_KMH = 4;
// Canonical hazard thresholds. Keep in sync with TD_WT_HAZ in environment.mjs
// and WT_HAZ in WeatherTimelineWidget.mjs (the single weather-hazard engine).
var TD_ENV_HAZ = {
  freeze: 0, freezeSevere: -3,
  heat: 30, heatSevere: 36,
  windHigh: 40, windSevere: 45,
  rainHeavy: 60, rainSevere: 80
};

function _tdEnvNum(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }

// Haversine km — local copy so the module has no dependency on the
// RouteUiHelpers window bridge (which classic include consumers may not have
// loaded yet).
function _tdEnvHaversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Waypoints with usable coordinates, in travel order.
function _tdEnvRouteWaypoints(state) {
  var wps = (state && Array.isArray(state.routeWaypoints)) ? state.routeWaypoints : [];
  var out = [];
  for (var i = 0; i < wps.length; i++) {
    var wp = wps[i];
    if (wp && _tdEnvNum(wp.lat) != null && _tdEnvNum(wp.lon) != null) out.push(wp);
  }
  return out;
}

// Cumulative along-route distance (km) per waypoint.
function _tdEnvCumulativeKm(wps) {
  var out = [];
  var acc = 0;
  for (var i = 0; i < wps.length; i++) {
    if (i > 0) acc += _tdEnvHaversineKm(wps[i - 1].lat, wps[i - 1].lon, wps[i].lat, wps[i].lon);
    out.push(acc);
  }
  return out;
}

/** Grid-cell dedupe key for a coordinate. */
globalThis.tdTripEnvelopeCellKey = function tdTripEnvelopeCellKey(lat, lon) {
  var la = _tdEnvNum(lat), lo = _tdEnvNum(lon);
  if (la == null || lo == null) return '';
  return Math.round(la / TD_ENV_CELL_DEG) + ',' + Math.round(lo / TD_ENV_CELL_DEG);
};

/**
 * Evenly-spaced envelope samples along the route (always including the start
 * and end). Returns [] when the trip has no usable route geometry.
 *   [{ lat, lon, name, distKm, pointType }]
 */
globalThis.tdTripEnvelopeSamples = function tdTripEnvelopeSamples(state, opts) {
  opts = opts || {};
  var cap = Math.max(2, opts.max || TD_ENV_MAX_SAMPLES);
  var wps = _tdEnvRouteWaypoints(state);
  if (!wps.length) return [];
  if (wps.length === 1) {
    return [{ lat: wps[0].lat, lon: wps[0].lon, name: wps[0].name || '', distKm: 0, pointType: wps[0].pointType || null }];
  }
  var cum = _tdEnvCumulativeKm(wps);
  var total = cum[cum.length - 1];
  // Degenerate (all points identical) — only the endpoints are meaningful.
  if (!(total > 0)) {
    return [{ lat: wps[0].lat, lon: wps[0].lon, name: wps[0].name || '', distKm: 0, pointType: wps[0].pointType || null }];
  }
  var picked = [];
  var usedIdx = {};
  for (var s = 0; s < cap; s++) {
    var target = (s / (cap - 1)) * total;
    var best = -1, bestDelta = Infinity;
    for (var w = 0; w < wps.length; w++) {
      var delta = Math.abs(cum[w] - target);
      if (delta < bestDelta) { bestDelta = delta; best = w; }
    }
    if (best >= 0 && !usedIdx[best]) {
      usedIdx[best] = true;
      picked.push({
        lat: wps[best].lat, lon: wps[best].lon,
        name: wps[best].name || '',
        distKm: cum[best],
        pointType: wps[best].pointType || null
      });
    }
  }
  return picked;
};

/**
 * Named weather nodes: start, destination, and every notable waypoint (one
 * carrying a pointType). Dense helper samples carry no type and are never
 * nodes. Capped at TD_ENV_MAX_NODES, always keeping start + destination.
 *   [{ lat, lon, name, distKm, pointType, kind }]
 */
globalThis.tdTripEnvelopeNamedNodes = function tdTripEnvelopeNamedNodes(state, opts) {
  opts = opts || {};
  var cap = Math.max(2, opts.max || TD_ENV_MAX_NODES);
  var wps = _tdEnvRouteWaypoints(state);
  if (!wps.length) return [];
  var cum = _tdEnvCumulativeKm(wps);
  var nodes = [];
  var seen = {};
  function push(idx, kind) {
    if (idx < 0 || idx >= wps.length || seen[idx]) return;
    seen[idx] = true;
    nodes.push({
      lat: wps[idx].lat, lon: wps[idx].lon,
      name: wps[idx].name || '',
      distKm: cum[idx],
      pointType: wps[idx].pointType || null,
      kind: kind
    });
  }
  push(0, 'start');
  push(wps.length - 1, 'destination');
  for (var i = 1; i < wps.length - 1 && nodes.length < cap; i++) {
    if (wps[i].pointType) push(i, 'poi');
  }
  return nodes;
};

/**
 * The ETA day index for a point at distKm. The trip's duration is spread
 * evenly across the route distance, so a point half way along a 4-day trip is
 * read on day 2 — not today. Returns 0 for single-day trips.
 */
globalThis.tdTripEnvelopeEtaDay = function tdTripEnvelopeEtaDay(state, distKm, totalKm) {
  var days = Math.max(1, Math.ceil(
    (state && typeof state.durationDays === 'number' && state.durationDays > 0) ? state.durationDays : 1));
  if (days <= 1) return 0;
  var d = _tdEnvNum(distKm), t = _tdEnvNum(totalKm);
  if (d == null || !(t > 0)) return 0;
  var frac = Math.min(1, Math.max(0, d / t));
  return Math.min(days - 1, Math.round(frac * (days - 1)));
};

/**
 * Normalize a provider day object (the wxRaw.days[i] shape) into an envelope
 * reading: { low, high, wind, rain, humidity, code }. Mirrors the slot shape
 * tdEnvWindowAggregate reads (start/peak/cold with wind/rain/humidity).
 */
globalThis.tdTripEnvelopeReadingFromDay = function tdTripEnvelopeReadingFromDay(day) {
  if (!day || typeof day !== 'object') return null;
  var low = _tdEnvNum(day.actualLow);
  var high = _tdEnvNum(day.actualHigh);
  var wind = null, rain = null, humidity = null;
  if (day.peak && _tdEnvNum(day.peak.wind) != null) wind = _tdEnvNum(day.peak.wind);
  else if (day.start && _tdEnvNum(day.start.wind) != null) wind = _tdEnvNum(day.start.wind);
  var slots = [day.start, day.peak, day.cold];
  for (var i = 0; i < slots.length; i++) {
    var s = slots[i];
    if (!s || typeof s !== 'object') continue;
    var wv = _tdEnvNum(s.wind);
    if (wv != null && (wind == null || wv > wind)) wind = wv;
    var rv = _tdEnvNum(s.rain);
    if (rv != null && (rain == null || rv > rain)) rain = rv;
    var hv = _tdEnvNum(s.humidity);
    if (hv != null && (humidity == null || hv > humidity)) humidity = hv;
  }
  if (low == null && high == null && wind == null && rain == null) return null;
  return { low: low, high: high, wind: wind, rain: rain, humidity: humidity, code: _tdEnvNum(day.code) };
};

/** Hazard rows for one reading (thresholds default to TD_ENV_HAZ). */
globalThis.tdTripEnvelopeHazards = function tdTripEnvelopeHazards(reading, thresholds) {
  var th = thresholds || TD_ENV_HAZ;
  var out = [];
  if (!reading) return out;
  if (_tdEnvNum(reading.low) != null && reading.low <= th.freeze) {
    out.push({ key: 'freeze', icon: '❄️', level: reading.low <= th.freezeSevere ? 'severe' : 'high', value: reading.low });
  }
  if (_tdEnvNum(reading.high) != null && reading.high >= th.heat) {
    out.push({ key: 'heat', icon: '🥵', level: reading.high >= th.heatSevere ? 'severe' : 'high', value: reading.high });
  }
  if (_tdEnvNum(reading.wind) != null && reading.wind >= th.windHigh) {
    out.push({ key: 'wind', icon: '💨', level: reading.wind >= th.windSevere ? 'severe' : 'high', value: reading.wind });
  }
  if (_tdEnvNum(reading.rain) != null && reading.rain >= th.rainHeavy) {
    out.push({ key: 'rain', icon: '🌧️', level: reading.rain >= th.rainSevere ? 'severe' : 'high', value: reading.rain });
  }
  return out;
};

/**
 * Fold (sample, day) entries into the trip envelope. An entry is
 *   { reading|null, dayIndex, distKm, lat, lon, name, cellKey }
 * A null reading means the sample's ETA was past the forecast horizon; it is
 * counted in outOfRange and contributes nothing else (never fabricated).
 */
globalThis.tdTripEnvelopeAggregate = function tdTripEnvelopeAggregate(entries, thresholds) {
  entries = Array.isArray(entries) ? entries : [];
  var lows = [], highs = [], winds = [], rains = [], hums = [];
  var outOfRange = 0, contributed = 0, maxDay = 0;
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i] || {};
    maxDay = Math.max(maxDay, _tdEnvNum(e.dayIndex) || 0);
    var r = e.reading;
    if (!r) { outOfRange++; continue; }
    var any = false;
    if (_tdEnvNum(r.low) != null) { lows.push(r.low); any = true; }
    if (_tdEnvNum(r.high) != null) { highs.push(r.high); any = true; }
    if (_tdEnvNum(r.wind) != null) { winds.push(r.wind); any = true; }
    if (_tdEnvNum(r.rain) != null) { rains.push(r.rain); any = true; }
    if (_tdEnvNum(r.humidity) != null) hums.push(r.humidity);
    if (any) contributed++;
  }
  var lo = lows.length ? Math.min.apply(null, lows) : null;
  var hi = highs.length ? Math.max.apply(null, highs) : null;
  var wind = winds.length ? Math.max.apply(null, winds) : null;
  var windLo = winds.length ? Math.min.apply(null, winds) : null;
  var rainLo = rains.length ? Math.min.apply(null, rains) : null;
  var rainHi = rains.length ? Math.max.apply(null, rains) : null;
  var humLo = hums.length ? Math.min.apply(null, hums) : null;
  var humHi = hums.length ? Math.max.apply(null, hums) : null;
  var env = {
    lo: lo, hi: hi,
    wind: wind, windLo: windLo, windHi: wind,
    rainLo: rainLo, rainHi: rainHi,
    humLo: humLo, humHi: humHi,
    days: maxDay + 1,
    samples: contributed,
    outOfRange: outOfRange,
    hazards: []
  };
  env.hazards = globalThis.tdTripEnvelopeHazards({ low: lo, high: hi, wind: wind, rain: rainHi }, thresholds);
  return env;
};

/**
 * Localized display strings for the envelope strip. Falls back to plain English
 * when the designer i18n seam is unavailable (Node tests).
 */
globalThis.tdTripEnvelopeSummary = function tdTripEnvelopeSummary(env) {
  if (!env) return null;
  var t = (typeof globalThis.tdI18nText === 'function')
    ? globalThis.tdI18nText
    : function (key, fallback) { return fallback || key; };
  var tempText = (env.lo != null && env.hi != null)
    ? (Math.round(env.lo) + '–' + Math.round(env.hi) + '°C') : '—';
  var windText = (env.wind != null) ? (Math.round(env.wind) + ' km/h') : '—';
  var labels = { freeze: 'Freezing', heat: 'Heat', wind: 'Wind', rain: 'Rain' };
  var hazards = (env.hazards || []).map(function (h) {
    return {
      key: h.key, icon: h.icon, level: h.level,
      label: t('designer.env.envelope.haz.' + h.key, labels[h.key] || h.key)
    };
  });
  return {
    tempText: tempText,
    windText: windText,
    hazards: hazards,
    daysText: t('designer.env.envelope.days', '{n}-day trip').replace('{n}', String(env.days || 1)),
    outOfRange: env.outOfRange || 0,
    samples: env.samples || 0
  };
};
