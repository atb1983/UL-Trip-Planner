/* envelope.mjs — Trip Weather Envelope (see docs/weather-providers.md).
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

// Reuse radius (km): readings within this distance share ONE forecast fetch.
// The provider answers with one place's weather, and 50 km is the bound within
// which that is honestly the same weather for a trip; beyond it a node can
// differ by a real amount (coast vs inland, valley vs ridge), so it is fetched
// separately. This is what keeps a 40-waypoint route from costing 40 calls
// without pretending two distant places share a forecast.
var TD_ENV_REUSE_KM = 50;
// Envelope samples (evenly spread along the route). A handful is enough to
// catch regional variation + the worst case; more would not change the range.
var TD_ENV_MAX_SAMPLES = 5;
// Named nodes (start + destination + typed POIs) — the per-place detail list.
var TD_ENV_MAX_NODES = 5;
// Fallback pace (km/h) when a trip has no usable duration to spread ETAs over.
var TD_ENV_DEFAULT_PACE_KMH = 4;
// Provider forecast horizon (days). Past it a sample has no real forecast, so
// it is counted out-of-range and the envelope falls back to seasonal normals
// rather than extending the last known day (which would be a fabrication).
var TD_ENV_FORECAST_HORIZON_DAYS = 16;
// Lead time (whole days from now) at which a reading stops being something to
// PACK for and becomes something to WATCH.
//
// This is the second axis of trust, and the one the card used to conflate with
// age: a day-14 forecast fetched a minute ago is FRESH and still unreliable,
// while a day-2 forecast fetched 9 hours ago is stale and still the best number
// that exists. Provider skill (and therefore whether a change would actually
// change a decision) falls off with distance, so past this horizon a reading
// stays on the card's advisory hazard list but must not silently rewrite the
// gear checklist — re-fetching a far day buys freshness, not accuracy.
var TD_ENV_ACTIONABLE_LEAD_DAYS = 5;
// Canonical hazard thresholds. Keep in sync with TD_WT_HAZ in environment.mjs
// and WT_HAZ in WeatherTimelineWidget.mjs (the single weather-hazard engine).
var TD_ENV_HAZ = {
  freeze: 0, freezeSevere: -3,
  heat: 30, heatSevere: 36,
  windHigh: 40, windSevere: 45,
  rainHeavy: 60, rainSevere: 80,
  // Precipitation AMOUNT (mm per 3h block) — a hazard `rain` cannot express: a
  // 20% chance of 12 mm soaks a route that an 80% chance of 0.4 mm never will.
  // Same numbers the Active Trip score uses (PRECIP_THRESH.MM = 5).
  precipMm: 5, precipMmSevere: 12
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

/**
 * Stable identity for a coordinate: the point's OWN coordinates as a string.
 * This is the client cache key and the RPC argument, so it must be exactly
 * reproducible for the same trip — and it is, because envelope samples are
 * picked from real waypoints (never interpolated), and a waypoint's stored
 * lat/lon does not move. It deliberately does NOT snap to a grid: a snapped
 * key would have thrown away the marker's true position in the request.
 */
globalThis.tdTripEnvelopePointKey = function tdTripEnvelopePointKey(lat, lon) {
  var la = _tdEnvNum(lat), lo = _tdEnvNum(lon);
  if (la == null || lo == null) return '';
  return la + ',' + lo;
};

/**
 * Cluster samples that can share ONE forecast fetch (the user's rule: reuse
 * unless the places are more than TD_ENV_REUSE_KM apart).
 *   [{ key, lat, lon, members: [sampleIndex, ...] }]
 *
 * Greedy in travel order, each cluster keyed to its FIRST member's exact
 * coordinates — never a running centre, and never a chain: two 40 km hops must
 * not collapse a 90 km route into one reading, so membership is always tested
 * against the anchor, not against the previous sample. A cluster's anchor is
 * therefore deterministic for a given trip, which is what makes the fetch and
 * the cache entry reproducible.
 *
 * At the fetch budget every further sample joins its NEAREST cluster instead of
 * being dropped: an unread sample is a hazard nobody saw, and "this reading is
 * shared" is a label a surface can state.
 */
globalThis.tdTripEnvelopeClusters = function tdTripEnvelopeClusters(samples, opts) {
  opts = opts || {};
  var km = _tdEnvNum(opts.reuseKm) != null ? opts.reuseKm : TD_ENV_REUSE_KM;
  var max = Math.max(1, opts.max || TD_ENV_MAX_SAMPLES);
  var list = Array.isArray(samples) ? samples : [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var s = list[i];
    if (!s || _tdEnvNum(s.lat) == null || _tdEnvNum(s.lon) == null) continue;
    var joined = false;
    for (var c = 0; c < out.length; c++) {
      if (_tdEnvHaversineKm(out[c].lat, out[c].lon, s.lat, s.lon) <= km) {
        out[c].members.push(i);
        joined = true;
        break;
      }
    }
    if (joined) continue;
    if (out.length >= max) {
      var best = 0, bestD = Infinity;
      for (var n = 0; n < out.length; n++) {
        var d = _tdEnvHaversineKm(out[n].lat, out[n].lon, s.lat, s.lon);
        if (d < bestD) { bestD = d; best = n; }
      }
      out[best].members.push(i);
      continue;
    }
    out.push({
      key: globalThis.tdTripEnvelopePointKey(s.lat, s.lon),
      lat: s.lat, lon: s.lon, members: [i]
    });
  }
  return out;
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
 * Whole days from NOW to trip day `dayIndex` — how far ahead the reading is.
 * Returns null when the trip has no usable start date (then no reading can be
 * dated, and callers must not filter on a guess).
 */
globalThis.tdTripEnvelopeLeadDays = function tdTripEnvelopeLeadDays(state, dayIndex) {
  if (!state) return null;
  var startMs = Date.parse(state.startDate || '');
  if (!isFinite(startMs)) return null;
  var di = _tdEnvNum(dayIndex);
  if (di == null) di = 0;
  var dayMs = startMs + di * 86400000;
  return Math.max(0, Math.floor((dayMs - Date.now()) / 86400000));
};

/**
 * 'actionable' | 'watch' for one trip day — the lead-time tier. A reading is
 * actionable while its day is close enough that a change in it would still
 * change a decision; past that it is worth WATCHING and worth stating, but not
 * worth re-packing for.
 *
 * An undateable trip returns 'actionable': when the lead time cannot be
 * measured at all, the reading stays in the band the gear is built from —
 * over-preparing is the safe side of this question.
 */
globalThis.tdTripEnvelopeLeadTier = function tdTripEnvelopeLeadTier(state, dayIndex) {
  var lead = globalThis.tdTripEnvelopeLeadDays(state, dayIndex);
  if (lead == null) return 'actionable';
  var horizon = (typeof TD_ENV_ACTIONABLE_LEAD_DAYS === 'number') ? TD_ENV_ACTIONABLE_LEAD_DAYS : 5;
  return (lead <= horizon) ? 'actionable' : 'watch';
};

/** The ONE owner of the actionable lead-time horizon (read by the gear pack). */
globalThis.tdTripEnvelopeActionableLeadDays = function tdTripEnvelopeActionableLeadDays() {
  return (typeof TD_ENV_ACTIONABLE_LEAD_DAYS === 'number') ? TD_ENV_ACTIONABLE_LEAD_DAYS : 5;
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
 * tdEnvWindowAggregate / tdEnvDayAggregate read (start/peak/cold with
 * wind/rain/humidity, plus the day's own hourly slots).
 */
globalThis.tdTripEnvelopeReadingFromDay = function tdTripEnvelopeReadingFromDay(day) {
  if (!day || typeof day !== 'object') return null;
  var low = _tdEnvNum(day.actualLow);
  var high = _tdEnvNum(day.actualHigh);
  var wind = null, rain = null, humidity = null, precipMm = null;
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
    // Amount per 3h block. A day that states none stays null: the envelope is
    // not allowed to read a missing measurement as "0 mm fell".
    var pv = _tdEnvNum(s.precipMm != null ? s.precipMm : s.precip);
    if (pv != null && (precipMm == null || pv > precipMm)) precipMm = pv;
  }
  if (low == null && high == null && wind == null && rain == null) return null;
  return { low: low, high: high, wind: wind, rain: rain, humidity: humidity, precipMm: precipMm, code: _tdEnvNum(day.code) };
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
  // The amount half: its own hazard ('precip'), not a second 'rain' row — the
  // reader needs to know WHICH question the route fails, chance or volume. Its
  // glyph is the DROPLET, not the rain cloud the chance row already spends:
  // a card that renders hazards as bare icons (the Active Trip envelope chip)
  // would otherwise print the same 🌧️ twice for one route.
  if (_tdEnvNum(reading.precipMm) != null && reading.precipMm >= th.precipMm) {
    out.push({ key: 'precip', icon: '💧', level: reading.precipMm >= th.precipMmSevere ? 'severe' : 'high', value: reading.precipMm });
  }
  return out;
};

/**
 * Fold (sample, day) entries into the trip envelope. An entry is
 *   { reading|null, dayIndex, distKm, lat, lon, name, clusterKey, sharedWith }
 * A null reading means the sample's ETA was past the forecast horizon; it is
 * counted in outOfRange and contributes nothing else (never fabricated).
 *
 * `clusters` (distinct forecasts fetched) and `shared` (places reading a
 * forecast that is not their own) are DERIVED from the entries here, not
 * stamped on by the fetch — so a re-anchored envelope keeps them true.
 */
globalThis.tdTripEnvelopeAggregate = function tdTripEnvelopeAggregate(entries, thresholds) {
  entries = Array.isArray(entries) ? entries : [];
  var lows = [], highs = [], winds = [], rains = [], hums = [], precips = [];
  // The same readings, restricted to the ACTIONABLE lead-time tier — the band
  // the gear checklist is built from (see TD_ENV_ACTIONABLE_LEAD_DAYS).
  var aLows = [], aHighs = [], aWinds = [], aRains = [], aPrecips = [];
  var outOfRange = 0, contributed = 0, maxDay = 0, shared = 0, clusters = 0;
  var actionable = 0, aMaxDay = 0;
  var seenClusters = {};
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i] || {};
    maxDay = Math.max(maxDay, _tdEnvNum(e.dayIndex) || 0);
    if (_tdEnvNum(e.sharedWith) > 0) shared++;
    var ck = e.clusterKey ? String(e.clusterKey) : '';
    if (ck && !seenClusters[ck]) { seenClusters[ck] = true; clusters++; }
    // An entry stamped 'watch' is a far-day reading: it stays in the whole-trip
    // range and in the hazard list (so nothing is hidden), and is deliberately
    // absent from the actionable band the packing list is built from. An entry
    // with NO tier counts as actionable — an unmeasurable lead time must not be
    // the reason a cold night leaves the checklist.
    var act = (e.tier !== 'watch');
    var r = e.reading;
    if (!r) { outOfRange++; continue; }
    if (act) { actionable++; aMaxDay = Math.max(aMaxDay, _tdEnvNum(e.dayIndex) || 0); }
    var any = false;
    if (_tdEnvNum(r.low) != null) { lows.push(r.low); if (act) aLows.push(r.low); any = true; }
    if (_tdEnvNum(r.high) != null) { highs.push(r.high); if (act) aHighs.push(r.high); any = true; }
    if (_tdEnvNum(r.wind) != null) { winds.push(r.wind); if (act) aWinds.push(r.wind); any = true; }
    if (_tdEnvNum(r.rain) != null) { rains.push(r.rain); if (act) aRains.push(r.rain); any = true; }
    if (_tdEnvNum(r.humidity) != null) hums.push(r.humidity);
    if (_tdEnvNum(r.precipMm) != null) { precips.push(r.precipMm); if (act) aPrecips.push(r.precipMm); any = true; }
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
  // Amount per 3h block: only a high makes sense as a hazard ("at least it
  // did not rain much" is not a warning), so `precipLo` is carried for shape
  // and completeness only.
  var precipLo = precips.length ? Math.min.apply(null, precips) : null;
  var precipHi = precips.length ? Math.max.apply(null, precips) : null;
  var env = {
    lo: lo, hi: hi,
    wind: wind, windLo: windLo, windHi: wind,
    rainLo: rainLo, rainHi: rainHi,
    precipLo: precipLo, precipHi: precipHi,
    humLo: humLo, humHi: humHi,
    days: maxDay + 1,
    samples: contributed,
    outOfRange: outOfRange,
    // How many separate forecasts this covers, and how many places read one
    // that is not their own. Stated on the card so "two nodes, one forecast"
    // is visible rather than implied (see tdTripEnvelopeSummary).
    clusters: clusters,
    shared: shared,
    // The actionable lead-time tier: what the trip's own near days ask for,
    // which is what the gear checklist is built from. `lo`/`hi` above stay the
    // WHOLE trip (far days included) so the advisory surfaces lose nothing.
    actionable: {
      lo: aLows.length ? Math.min.apply(null, aLows) : null,
      hi: aHighs.length ? Math.max.apply(null, aHighs) : null,
      wind: aWinds.length ? Math.max.apply(null, aWinds) : null,
      rain: aRains.length ? Math.max.apply(null, aRains) : null,
      // The amount band the Active Trip score + gear checklist widen on (null
      // when no near-day reading states one — an envelope from before this
      // field simply carries nothing, which leaves those readers unchanged).
      precipMm: aPrecips.length ? Math.max.apply(null, aPrecips) : null,
      days: aMaxDay + 1,
      entries: actionable
    },
    hazards: [],
    // Per-sample readings are carried so a surface can RE-ANCHOR the envelope
    // (drop the days already walked) without refetching — see
    // tdTripEnvelopeRemaining.
    entries: entries
  };
  env.hazards = globalThis.tdTripEnvelopeHazards({ low: lo, high: hi, wind: wind, rain: rainHi, precipMm: precipHi }, thresholds);
  return env;
};

/**
 * Re-anchor an envelope to the trip's REMAINING route after a check-in.
 * `checkins` are WaypointCheckins records (route-scoped, may carry lat/lon).
 * The last check-in that has coordinates anchors progress: every envelope
 * sample up to and including the nearest one is dropped, and the rest is
 * re-aggregated. Records without coordinates leave the envelope untouched
 * (never re-anchor on a guess). Returns the original envelope when there is
 * nothing to re-anchor.
 */
globalThis.tdTripEnvelopeRemaining = function tdTripEnvelopeRemaining(env, checkins, opts) {
  opts = opts || {};
  if (!env || !Array.isArray(env.entries) || !env.entries.length) return env || null;
  var list = Array.isArray(checkins) ? checkins : [];
  var anchor = null;
  for (var i = list.length - 1; i >= 0; i--) {
    var c = list[i];
    if (c && _tdEnvNum(c.lat) != null && _tdEnvNum(c.lon) != null) { anchor = c; break; }
  }
  if (!anchor) return env;
  var best = -1, bestD = Infinity;
  for (var e = 0; e < env.entries.length; e++) {
    var n = env.entries[e];
    if (!n || _tdEnvNum(n.lat) == null || _tdEnvNum(n.lon) == null) continue;
    var d = _tdEnvHaversineKm(anchor.lat, anchor.lon, n.lat, n.lon);
    if (d < bestD) { bestD = d; best = e; }
  }
  if (best < 0) return env;
  var remaining = env.entries.slice(best + 1);
  if (!remaining.length) {
    return {
      lo: null, hi: null, wind: null, days: env.days,
      samples: 0, outOfRange: 0, hazards: [], entries: [],
      basis: 'complete', reanchored: true, dropped: env.entries.length
    };
  }
  var re = globalThis.tdTripEnvelopeAggregate(remaining, opts.thresholds);
  re.reanchored = true;
  re.dropped = best + 1;
  // Keep an explicit non-forecast basis (normals / mixed) from the source; a
  // plain forecast recomputes from whether the remaining samples are in range.
  if (env.basis === 'normals') re.basis = (re.outOfRange === remaining.length) ? 'normals' : 'mixed';
  else re.basis = (re.outOfRange > 0) ? 'mixed' : 'forecast';
  return re;
};

/**
 * Seasonal (climate) normals over the trip's own days — the honest answer for
 * a trip whose window is past the forecast horizon. Uses the SAME
 * deterministic formula the Conditions card already falls back to
 * (tdEnvWindowAggregate) so normals never disagree with the rest of the card.
 * Explicitly NOT a forecast: basis 'normals', no hazards, no real readings.
 */
globalThis.tdTripEnvelopeSeasonalNormals = function tdTripEnvelopeSeasonalNormals(state, samples) {
  if (!state || !Array.isArray(samples) || !samples.length) return null;
  var start = new Date(state.startDate || Date.now());
  if (isNaN(start.getTime())) start = new Date();
  var total = samples[samples.length - 1].distKm || 0;
  var days = Math.max(1, Math.ceil(
    (typeof state.durationDays === 'number' && state.durationDays > 0) ? state.durationDays : 1));
  var lo = Infinity, hi = -Infinity;
  for (var i = 0; i < samples.length; i++) {
    var dayIndex = globalThis.tdTripEnvelopeEtaDay(state, samples[i].distKm, total);
    var day = new Date(start.getTime() + dayIndex * 86400000);
    var d0 = new Date(day.getFullYear(), 0, 0);
    var doy = Math.floor((day - d0) / 86400000);
    var season = Math.sin((doy - 80) / 365 * 2 * Math.PI);
    var avg = Math.round(8 + season * 10);
    lo = Math.min(lo, avg - 8);
    hi = Math.max(hi, avg + 5);
  }
  if (!isFinite(lo) || !isFinite(hi)) return null;
  return {
    lo: lo, hi: hi,
    wind: null, windLo: null, windHi: null,
    rainLo: null, rainHi: null, humLo: null, humHi: null,
    days: days, samples: 0, outOfRange: samples.length,
    hazards: [], basis: 'normals'
  };
};

/**
 * Decide which envelope a surface should show, and label its basis:
 *   'forecast' — every sample had a real reading.
 *   'mixed'    — some in range, some past the horizon (real figures + note).
 *   'normals'  — nothing in range; seasonal normals only (never fabricated).
 */
globalThis.tdTripEnvelopeResolve = function tdTripEnvelopeResolve(forecastEnv, normalsEnv) {
  if (forecastEnv && forecastEnv.samples > 0) {
    forecastEnv.basis = (forecastEnv.outOfRange > 0) ? 'mixed' : 'forecast';
    return forecastEnv;
  }
  return normalsEnv || null;
};

/**
 * Localized display strings for the envelope strip. Falls back to plain English
 * when the designer i18n seam is unavailable (Node tests).
 */
/**
 * A temperature RANGE as one readable string.
 *
 * A tight en dash is right for two positive readings ("11–36°C"), but between
 * two MINUS signs it reads as a doubled dash — "-3–-1°C" looks like the minus
 * was typed twice (user report). When either bound is negative the range is
 * stated with words instead: "-3 to -1°C" / "-3 a -1°C", localized through the
 * designer's one i18n seam.
 *
 * `opts.unit` is appended as-is; pass '' when the caller adds the unit itself.
 */
globalThis.tdFormatTempRange = function tdFormatTempRange(lo, hi, opts) {
  var unit = (opts && typeof opts.unit === 'string') ? opts.unit : '°C';
  var loN = Number(lo);
  var hiN = Number(hi);
  if (!isFinite(loN) || !isFinite(hiN)) return '';
  var loS = String(Math.round(loN));
  var hiS = String(Math.round(hiN));
  if (loS === hiS) return loS + unit;
  if (loN < 0 || hiN < 0) {
    var t = (typeof globalThis.tdI18nText === 'function')
      ? globalThis.tdI18nText
      : function (key, fallback) { return fallback || key; };
    return t('designer.env.rangeTo', '{lo} to {hi}')
      .replace('{lo}', loS).replace('{hi}', hiS) + unit;
  }
  return loS + '\u2013' + hiS + unit;
};

globalThis.tdTripEnvelopeSummary = function tdTripEnvelopeSummary(env) {
  if (!env) return null;
  var t = (typeof globalThis.tdI18nText === 'function')
    ? globalThis.tdI18nText
    : function (key, fallback) { return fallback || key; };
  var tempText = (env.lo != null && env.hi != null)
    ? globalThis.tdFormatTempRange(env.lo, env.hi) : '—';
  var windText = (env.wind != null) ? (Math.round(env.wind) + ' km/h') : '—';
  // Peak precipitation amount across the route's readings (mm per 3h block).
  // '' — not "0 mm" — when no reading states one: an unmeasured amount is not
  // a dry route, and the strip omits the part rather than claiming it.
  var _precipMm = _tdEnvNum(env.precipHi);
  var precipText = (_precipMm != null && _precipMm > 0)
    ? t('designer.env.mm', '{mm} mm').replace('{mm}',
      String(_precipMm >= 10 ? Math.round(_precipMm) : Math.round(_precipMm * 10) / 10))
    : '';
  var labels = { freeze: 'Freezing', heat: 'Heat', wind: 'Wind', rain: 'Rain', precip: 'Heavy rain' };
  var hazards = (env.hazards || []).map(function (h) {
    return {
      key: h.key, icon: h.icon, level: h.level,
      label: t('designer.env.envelope.haz.' + h.key, labels[h.key] || h.key)
    };
  });
  var basis = env.basis || 'forecast';
  var basisFallback = {
    forecast: 'Forecast', mixed: 'Forecast + normals',
    normals: 'Seasonal normals', complete: 'Trip complete'
  };
  // The actionable (near-window) band, and whether the whole-trip range is
  // wider than it — the far days disagree with the near ones, which is exactly
  // when a reader needs to know WHICH range the packing list was built from.
  var act = env.actionable || null;
  var actLo = (act && act.lo != null) ? act.lo : null;
  var actHi = (act && act.hi != null) ? act.hi : null;
  var hasAct = (actLo != null || actHi != null);
  var actText = '';
  if (hasAct) {
    // One missing bound is a dash, not a range — the helper needs both.
    actText = (actLo != null && actHi != null)
      ? globalThis.tdFormatTempRange(actLo, actHi)
      : ((actLo != null ? Math.round(actLo) : '—') + '–' + (actHi != null ? Math.round(actHi) : '—') + '°C');
  }
  var farWider = hasAct && actLo != null && actHi != null
    && env.lo != null && env.hi != null
    && (env.lo < actLo || env.hi > actHi);
  return {
    tempText: tempText,
    windText: windText,
    precipText: precipText,
    hazards: hazards,
    basis: basis,
    basisLabel: t('designer.env.envelope.basis.' + basis, basisFallback[basis] || basisFallback.forecast),
    reanchored: env.reanchored === true,
    reanchoredLabel: t('designer.env.envelope.reanchored', 'remaining route'),
    // The gear checklist's band: the near-window readings only.
    actionableLo: actLo,
    actionableHi: actHi,
    actionableText: actText,
    actionableEntries: (act && act.entries) || 0,
    farWider: farWider,
    nearLabel: t('designer.env.envelope.near', 'near days {range}').replace('{range}', actText),
    // Label for the reuse rule: how many places are reading a forecast that is
    // another place's. 0 (the common case) renders nothing at all.
    shared: env.shared || 0,
    sharedLabel: t('designer.env.envelope.reused', '{n} nearby places share one forecast')
      .replace('{n}', String(env.shared || 0)),
    clusters: env.clusters || 0,
    daysText: t('designer.env.envelope.days', '{n}-day trip').replace('{n}', String(env.days || 1)),
    outOfRange: env.outOfRange || 0,
    samples: env.samples || 0
  };
};
