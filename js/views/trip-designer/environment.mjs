/* environment.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */
import { fetchStamp, readForecast } from '../../offline-readiness.mjs';

globalThis.tdEnvSelectedLocKey = function tdEnvSelectedLocKey(state) {
  return (state && state.envForecastLoc) || 'origin';
};;

globalThis.tdEnvSelectedLocLabel = function tdEnvSelectedLocLabel(state, key) {
  key = key || tdEnvSelectedLocKey(state);
  if (!state) return '';
  if (key === 'origin') return tdOriginLabel(state) || state.originName || state.origin || '';
  if (key === 'destination') {
    return (state.destinationName && !tdLooksLikeCoords(state.destinationName))
      ? state.destinationName : (state.destination || '');
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var name = (state.destinations && state.destinations[idx]) ? state.destinations[idx] : '';
    return name || state[key + 'Name'] || '';
  }
  return '';
};;

globalThis.tdEnvLocPayload = function tdEnvLocPayload(state, key) {
  if (!state) return null;
  key = key || tdEnvSelectedLocKey(state);
  if (key === 'destination') {
    if (typeof state.destinationLat === 'number' && typeof state.destinationLon === 'number') {
      return { lat: state.destinationLat, lon: state.destinationLon,
        name: state.destinationName || state.destination || 'Destination' };
    }
    var dName = (state.destinationName && !tdLooksLikeCoords(state.destinationName))
      ? state.destinationName : state.destination;
    return dName || null;
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var name = (state.destinations && state.destinations[idx]) ? state.destinations[idx] : '';
    return name || state[key + 'Name'] || null;
  }
  // origin — no payload resolution here; tdResolveForecastLocation handles
  // the home/coords fallback chain for the start point.
  return null;
};;

globalThis.tdEnvHasForecastFor = function tdEnvHasForecastFor(state, wx) {
  if (!wx || wx.isDemo || wx.demo || typeof wx.temp !== 'number') return false;
  var fetchedKey = (typeof window !== 'undefined') ? String(window.__tdForecastOrigin || '').trim().toLowerCase() : '';
  if (!fetchedKey) return true;
  var locPayload = tdResolveForecastLocation(state);
  // A DEVICE COPY read for the selected place is evidence about that place.
  // tdPrefillForecastForLocation stamps the key it answered for; without this,
  // swapping to a place whose cached copy exists still failed the marker/name
  // checks (the marker names the place fetched BEFORE the swap), and the card
  // showed "No forecast for this location yet" over data it had just read
  // (user report 2026-11-17: switching location always shows it).
  var payloadLocKey = (typeof wx._locKey === 'string') ? wx._locKey.trim().toLowerCase() : '';
  if (payloadLocKey) {
    try {
      var selKeyNow = (typeof locPayload === 'string')
        ? String(locPayload).trim().toLowerCase()
        : (locPayload ? (String(locPayload.lat) + ',' + String(locPayload.lon)).toLowerCase() : '');
      if (selKeyNow && payloadLocKey === selKeyNow) return true;
    } catch (_) { /* fall through to the marker/name rules */ }
  }
  var locKey = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload ? (String(locPayload.lat) + ',' + String(locPayload.lon)).toLowerCase() : '');
  if (!!locKey && fetchedKey === locKey) return true;
  // Coordinate-proximity tolerance (user report 2026-09): the briefing
  // Conditions card read "No forecast yet · My Location · Updated just
  // now" while the Forecast widget showed the SAME place's forecast. Home
  // coordinates reach the seam at different precision from different home
  // stores — the AT live bridge books from user_location_coords / draft
  // coords while the designer fetch resolves td_home_location — and the
  // server echo names can differ per surface, so the exact-key and the
  // name tolerances below can still miss the same spot. When BOTH sides
  // are numeric "lat,lon" keys, accept a payload booked within ~2 km
  // (~0.02° lat/lon) of the selected location. Real settlements are far
  // farther apart than 2 km, so this can never accept a payload for
  // another place.
  try {
    var _coordOf = function (k) {
      var parts = String(k || '').split(',');
      if (parts.length !== 2) return null;
      var la = parseFloat(parts[0]);
      var lo = parseFloat(parts[1]);
      return (isFinite(la) && isFinite(lo)) ? { lat: la, lon: lo } : null;
    };
    var _fetchedC = _coordOf(fetchedKey);
    var _selC = _coordOf(locKey);
    if (_fetchedC && _selC && Math.abs(_fetchedC.lat - _selC.lat) < 0.02 &&
        Math.abs(_fetchedC.lon - _selC.lon) < 0.02) return true;
  } catch (_) { /* best-effort */ }
  // Key-format tolerance (2026-09): the AT live bridge publishes this seam
  // under a numeric "lat,lon" key while the designer's own fetch keys a
  // NAME origin by its string (and vice versa) — same place, different
  // bookkeeping, which blanked the env grid ("No forecast yet") even
  // though real weather existed. Accept a real payload whose own location
  // name matches the selected forecast location's name. Never matches
  // across locations, and a payload without a location name stays
  // unmatched (the strict key check is the only path for those).
  try {
    var wxName = String(wx.location || '').trim().toLowerCase();
    var selName = (locPayload && typeof locPayload === 'object' && locPayload.name)
      ? String(locPayload.name).trim().toLowerCase()
      : (typeof locPayload === 'string' ? String(locPayload).trim().toLowerCase() : '');
    if (wxName && selName && wxName === selName) return true;
    // Friendly-label tolerance (2026-09): the AT live bridge names its
    // payload after the draft origin label ("My Location") while the
    // designer may resolve the same origin to home coords — same place,
    // different bookkeeping. Accept when the payload's own location name
    // matches the SELECTED location's label.
    var selLabel = String(tdEnvSelectedLocLabel(state) || '').trim().toLowerCase();
    if (wxName && selLabel && wxName === selLabel) return true;
  } catch (_) { /* best-effort */ }
  return false;
};;

globalThis.tdEnvPayloadCoversSelected = function tdEnvPayloadCoversSelected(state, wx) {
  if (!state || !wx || typeof wx.temp !== 'number') return false;
  if (wx.isDemo || wx.demo) {
    // Demo payload: covered only when it was resolved FOR the selected
    // location (untagged legacy payloads are treated as covering — they
    // predate the loc-row and match the pre-existing demo behavior).
    if (wx._locKey) {
      var locPayload = tdResolveForecastLocation(state);
      var locKey = (typeof locPayload === 'string')
        ? String(locPayload).trim().toLowerCase()
        : (locPayload ? (locPayload.lat + ',' + locPayload.lon).toLowerCase() : '');
      if (!!locKey && String(wx._locKey).toLowerCase() === locKey) return true;
      // Friendly-name tolerance (2026-09): demo payloads resolved for the
      // origin are tagged with the RAW origin label ("My Location") while
      // the coverage check resolves the origin to its home coords — same
      // place, different bookkeeping, which blanked the Conditions card
      // with "No forecast for this location yet" even though the start
      // point was set and demo data for that exact place was present.
      // Accept the tag when it matches the selected location's label or
      // the resolved payload's name (never matches across locations: the
      // tag and the label both refer to the SELECTED loc).
      try {
        var tag = String(wx._locKey).trim().toLowerCase();
        var selLabel = String(tdEnvSelectedLocLabel(state) || '').trim().toLowerCase();
        if (tag && selLabel && tag === selLabel) return true;
        if (locPayload && typeof locPayload === 'object' && locPayload.name) {
          var pName = String(locPayload.name).trim().toLowerCase();
          if (tag && pName && tag === pName) return true;
        }
      } catch (_) { /* best-effort */ }
      return false;
    }
    return true;
  }
  return tdEnvHasForecastFor(state, wx);
};;

globalThis.tdEnvFreshState = function tdEnvFreshState(state, wx) {
  if (!state || !state.origin || !state.startDate) return 'none';
  var hasReal = !!(wx && typeof wx.temp === 'number' && !wx.isDemo && !wx.demo);
  if (hasReal && tdEnvHasForecastFor(state, wx)) {
    // fetchStamp prefers the device copy's own store time (_storeTs) over the
    // fetch clock — a cache-served payload must be able to read as stale.
    var stamp = fetchStamp(wx);
    return (typeof stamp === 'number' && (Date.now() - stamp) > 5 * 60 * 60 * 1000) ? 'stale' : 'cached';
  }
  // Demo / seasonal payload: it represents the current preview, so fresh
  // (< 5h) reads as cached, older as stale — never "no forecast". Scoped
  // to demo-marked payloads only: a real payload that merely lacks a
  // forecast for the selected location must stay 'none' (no forecast).
  if (wx && (wx.isDemo || wx.demo)) {
    var demoStamp = fetchStamp(wx);
    if (typeof demoStamp === 'number') {
      return (Date.now() - demoStamp) > 5 * 60 * 60 * 1000 ? 'stale' : 'cached';
    }
    return 'none';
  }
  return 'none';
};;

/**
 * Is a resolved location label a NAME, or the app's own words for "your
 * location"? 'My Location' / 'Current Location' are the two sentinels every
 * origin flow writes when it knows the coords but not the place (tdOriginLabel
 * for home coords, the presets' homeOrigin, the home chip) — so a chip that
 * prefixes one with "Home — " names a single thing twice.
 */
globalThis.tdEnvLocLabelIsGeneric = function tdEnvLocLabelIsGeneric(label) {
  var v = String(label || '').trim().toLowerCase();
  // 'Home base' (and every older spelling of it) is the same sentinel 'My
  // Location' was — one list, tdIsHomeLabel, so a chip can never prefix
  // "Home — Home base" after the rename.
  if (typeof tdIsHomeLabel === 'function') return !!tdIsHomeLabel(v) || v === 'current location';
  return v === 'my location' || v === 'home base' || v === 'current location';
};;

globalThis.tdEnvLocOptions = function tdEnvLocOptions(state) {
  var out = [];
  if (!state) return out;
  var originLabel = tdEnvSelectedLocLabel(state, 'origin');
  if (state.origin && originLabel) {
    // ONE name per chip (user request: "can we remove duplications here?"):
    // the icon already says "home", so the role WORD is only worth printing
    // when the place has a name of its own ('Home — Madrid'). A generic
    // label IS the role — "Home — My Location" said one thing twice, and the
    // "My Location" half is the one that carries information.
    var _genericOrigin = tdEnvLocLabelIsGeneric(originLabel);
    var _originDisplay = originLabel;
    if (_genericOrigin) {
      var _isHome = (typeof tdIsHomeLabel === 'function') ? !!tdIsHomeLabel(String(originLabel || '').toLowerCase()) : false;
      _originDisplay = _isHome ? tdI18nText('location.homeBase', 'Home base') : tdI18nText('designer.env.loc.home', 'Home');
    }
    out.push({ key: 'origin',
      icon: 'home',
      label: _genericOrigin
        ? _originDisplay
        : tdI18nText('designer.env.loc.home', 'Home') + ' — ' + originLabel });
  }
  if (state.destination) {
    var dLabel = tdEnvSelectedLocLabel(state, 'destination');
    if (dLabel) {
      // A ROUND TRIP HAS NO DESTINATION TO END AT (user report 2026-11): the
      // far point is where the trip turns back, so calling it "Destination"
      // contradicted the shape chip and the return leg. The chip names the
      // place's ROLE in this trip — Turnaround — while the key stays
      // `destination` (it is the same forecast location, not a new one).
      var destRoleKey = state.roundTrip ? 'designer.env.loc.turnaround' : 'designer.env.loc.dest';
      var destRole = state.roundTrip ? 'Turnaround' : 'Destination';
      out.push({ key: 'destination',
        icon: 'destination',
        label: tdI18nText(destRoleKey, destRole) + ' — ' + dLabel });
    }
  }
  if (state.destinations && state.destinations.length) {
    for (var i = 0; i < state.destinations.length; i++) {
      var wName = state.destinations[i];
      if (!wName) continue;
      out.push({ key: 'destination-' + (i + 1),
        icon: 'waypoint',
        label: tdI18nText('designer.env.loc.waypoint', 'Waypoint') + ' — ' + wName });
    }
  }
  return out;
};;

/**
 * Does the Conditions card actually OFFER a location choice? ONE rule, asked
 * by both halves of the merged bar: the chip row hides without one, and the
 * status line above it names the place ONLY when no chip states it (user
 * request: the bar and the pressed chip were saying the same place twice).
 *
 * A stale selection is no choice: a key whose field was cleared since (the
 * destination removed in Where, a route cleared, a stop deleted) heals to the
 * first option here exactly as the selector heals it in state.
 */
globalThis.tdEnvLocHasChoice = function tdEnvLocHasChoice(state) {
  var opts = tdEnvLocOptions(state);
  if (!opts.length) return false;
  var selected = tdEnvSelectedLocKey(state);
  var exists = false;
  for (var i = 0; i < opts.length; i++) {
    if (opts[i].key === selected) { exists = true; break; }
  }
  if (!exists) selected = opts[0].key;
  return opts.length > 1 || selected !== 'origin';
};;

/**
 * AppCache probe params for ONE trip location key — never selection-dependent.
 *
 * `tdResolveForecastLocation` follows the SELECTED key, so asking it for
 * `origin` while Destination is pressed returns the destination (same trap
 * offline.mjs `_locParams` has). A per-chip badge must measure EACH place
 * against its own coords, so the origin chain here is home → coords only.
 *
 * Returns `{ lat, lon, name }` (the shape the weather RPCs are keyed under —
 * AppCache sorts keys, but the `name` field is part of the key), or null when
 * the place has no coordinates to key on.
 */
globalThis.tdEnvLocCacheParams = function tdEnvLocCacheParams(state, key) {
  if (!state) return null;
  key = key || 'origin';
  if (key === 'origin') {
    var home = (typeof tdResolveHomeMatch === 'function') ? tdResolveHomeMatch(state) : null;
    if (home && isFinite(home.lat) && isFinite(home.lon)) {
      return { lat: home.lat, lon: home.lon,
        name: home.name || state.originName || String(state.origin || 'Home') };
    }
    var coords = (typeof tdResolveOriginCoords === 'function') ? tdResolveOriginCoords(state) : null;
    if (coords) {
      return { lat: coords.lat, lon: coords.lon,
        name: state.originName || String(state.origin || '') };
    }
    return null;
  }
  if (key === 'destination') {
    if (typeof state.destinationLat === 'number' && typeof state.destinationLon === 'number') {
      return { lat: state.destinationLat, lon: state.destinationLon,
        name: state.destinationName || state.destination || 'Destination' };
    }
    var dp = (typeof tdEnvLocPayload === 'function') ? tdEnvLocPayload(state, 'destination') : null;
    if (dp && typeof dp === 'object' && typeof dp.lat === 'number' && isFinite(dp.lat)) return dp;
    return null;
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var latKey = 'destination-' + (idx + 1) + 'Lat';
    var lonKey = 'destination-' + (idx + 1) + 'Lon';
    if (typeof state[latKey] === 'number' && typeof state[lonKey] === 'number') {
      return { lat: state[latKey], lon: state[lonKey],
        name: state['destination-' + (idx + 1) + 'Name']
          || (state.destinations && state.destinations[idx])
          || ('Destination ' + (idx + 1)) };
    }
    var ep = (typeof tdEnvLocPayload === 'function') ? tdEnvLocPayload(state, key) : null;
    if (ep && typeof ep === 'object' && typeof ep.lat === 'number' && isFinite(ep.lat)) return ep;
    return null;
  }
  return null;
};;

// ── "The same spot, by another key" ──────────────────────────────────
// 0.02° of latitude is ~2.2 km — the SAME box tdEnvHasForecastFor already
// tolerates when it accepts a payload booked at a slightly different precision.
// Two trip places inside it are one weather cell for every provider this app
// calls, so a forecast stored for one of them covers the other (user report: a
// Forecast reuse radius (km): within this distance the weather is treated as
// the same for trip places, so a nearby cached forecast covers a location chip
// and we avoid redundant fetches. Beyond this, places are fetched separately.
// Matches the trip-envelope clustering rule (envelope.mjs, 50 km).
var _TD_ENV_FORECAST_REUSE_KM = 50;

function _tdEnvHaversineKm(lat1, lon1, lat2, lon2) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.haversineKm === 'function') {
      return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
    }
  } catch (_) { /* fall through */ }
  var toRad = function (d) { return d * Math.PI / 180; };
  var R = 6371;
  var dLat = toRad(lat2 - lat1);
  var dLon = toRad(lon2 - lon1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2))
    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function _tdEnvForecastNearby(a, b, km) {
  if (!a || !b) return false;
  if (typeof a.lat !== 'number' || typeof a.lon !== 'number'
      || typeof b.lat !== 'number' || typeof b.lon !== 'number') return false;
  if (!isFinite(a.lat) || !isFinite(a.lon) || !isFinite(b.lat) || !isFinite(b.lon)) return false;
  var limit = (typeof km === 'number' && isFinite(km)) ? km : _TD_ENV_FORECAST_REUSE_KM;
  try {
    return _tdEnvHaversineKm(a.lat, a.lon, b.lat, b.lon) <= limit;
  } catch (_) { return false; }
}

function _tdEnvReadCachedEntry(method, params) {
  var w = (typeof window !== 'undefined') ? window : null;
  if (!w || !w.AppCache || typeof w.AppCache.peek !== 'function') return null;
  try { return w.AppCache.peek(method, params) || null; } catch (_) { return null; }
}

function _tdEnvPutCachedEntry(method, params, entry) {
  var w = (typeof window !== 'undefined') ? window : null;
  if (!w || !w.AppCache || typeof w.AppCache.put !== 'function') return false;
  if (!entry || !entry.data) return false;
  try {
    var ttl = (typeof entry.ttl === 'number' && entry.ttl > 0) ? entry.ttl : 21600;
    w.AppCache.put(method, params, entry.data, ttl);
    return true;
  } catch (_) { return false; }
}

function _tdEnvForecastSourceEntryForParams(params) {
  if (!params) return null;
  var methods = ['getWeatherForecast', 'getCurrentWeather'];
  for (var i = 0; i < methods.length; i++) {
    var m = methods[i];
    var e = _tdEnvReadCachedEntry(m, params);
    if (e && e.data) return e;
    if (typeof params.lat === 'number' && typeof params.lon === 'number') {
      e = _tdEnvReadCachedEntry(m, { lat: params.lat, lon: params.lon });
      if (e && e.data) return e;
    }
  }
  // Fallback: if readForecast sees a usable cached forecast (any supported
  // method/key shape), treat params as having a shareable source even if we
  // can't directly peek the raw entry object here.
  try {
    if (typeof readForecast === 'function') {
      var r = readForecast(params);
      if (r && r.state !== 'none' && r.data) return { data: r.data, ts: r.ts, ttl: r.ttl || 21600 };
    }
  } catch (_) { /* best-effort */ }
  return null;
}

/**
 * Does another place ON THIS TRIP hold a device copy that covers `key`?
 *
 * Candidate places come from `tdEnvLocOptions` — the trip's own start, finish
 * and stops — so this never ranges over the whole store: those are the places
 * whose weather the card can be asked to describe. A neighbour with no stored
 * copy is not evidence either way, so it is skipped rather than counted.
 *
 * Within the 50 km reuse radius the same forecast is good enough, so a cached
 * forecast for a nearby trip place (or its cell) covers this place.
 */
function _tdEnvForecastSharedFrom(state, key, params) {
  if (!params || typeof tdEnvLocOptions !== 'function') return null;
  var opts = [];
  try { opts = tdEnvLocOptions(state) || []; } catch (_) { return null; }
  for (var i = 0; i < opts.length; i++) {
    var other = opts[i] && opts[i].key;
    if (!other || other === key) continue;
    var otherParams = null;
    try { otherParams = tdEnvLocCacheParams(state, other); } catch (_) { otherParams = null; }
    if (!otherParams) continue;
    if (!_tdEnvForecastNearby(params, otherParams, _TD_ENV_FORECAST_REUSE_KM)) continue;
    var entry = _tdEnvForecastSourceEntryForParams(otherParams);
    if (entry) return { key: other, params: otherParams, entry: entry };
  }
  return null;
}

function _tdEnvAliasNearbyForecast(state, key, params, src) {
  if (!params || (typeof params.lat !== 'number') || (typeof params.lon !== 'number')) return false;
  var w = (typeof window !== 'undefined') ? window : null;
  var hasStore = !!(w && w.AppCache && typeof w.AppCache.peek === 'function' && typeof w.AppCache.put === 'function');
  if (!hasStore) return false;
  try {
    var own = readForecast(params);
    if (!own || own.state === 'none') own = readForecast(params, { method: 'getWeatherForecast' });
    if (own && own.state !== 'none') return true;
  } catch (_) { /* continue */ }
  if (!src || !src.entry) src = _tdEnvForecastSharedFrom(state, key, params);
  if (!src || !src.entry) return false;
  var changed = false;
  var methods = ['getWeatherForecast', 'getCurrentWeather'];
  for (var i = 0; i < methods.length; i++) {
    var method = methods[i];
    try {
      var ownEntry = _tdEnvReadCachedEntry(method, params);
      if (!ownEntry || !ownEntry.data) changed = _tdEnvPutCachedEntry(method, params, src.entry) || changed;
    } catch (_) {}
    try {
      var cellParams = { lat: params.lat, lon: params.lon };
      var cellEntry = _tdEnvReadCachedEntry(method, cellParams);
      if (!cellEntry || !cellEntry.data) changed = _tdEnvPutCachedEntry(method, cellParams, src.entry) || changed;
    } catch (_) {}
  }
  return changed;
}

/**
 * The 50 km reuse rule, made READABLE by the card.
 *
 * `tdEnvLocForecastMissing` already declares a nearby trip place "covered"
 * when another place within the reuse radius holds the forecast — but a
 * covered place only DISPLAYS that forecast if the shared copy exists under
 * its OWN key, and the card's reader (`tdPrefillForecastForLocation`) only
 * asks AppCache for the selected place's exact args. So switching to a
 * destination 12 km from the start showed "No forecast for this location
 * yet" over a forecast the device had (user report 2026-11-17).
 *
 * This seam is that missing half: find a sharing place, write the copy under
 * `key`'s own params (the same write the chip badge and the offline card
 * describe), and answer the payload plus the source entry so a reader can
 * stamp its honest age. Null means "nothing nearby either" — never a guess.
 */
globalThis.tdEnvReuseNearbyForecast = function tdEnvReuseNearbyForecast(state, key) {
  if (!state || typeof tdEnvLocCacheParams !== 'function') return null;
  key = key || tdEnvSelectedLocKey(state);
  var params = null;
  try { params = tdEnvLocCacheParams(state, key); } catch (_) { params = null; }
  if (!params) return null;
  var src = _tdEnvForecastSharedFrom(state, key, params);
  if (!src) return null;
  try { _tdEnvAliasNearbyForecast(state, key, params, src); } catch (_) { /* read-back still decides */ }
  var entry = _tdEnvForecastSourceEntryForParams(params);
  if (!entry || !entry.data) return null;
  return { payload: entry.data, entry: entry, from: src.key, params: params };
};;

function _tdEnvAliasForecastToNearbyTripPlaces(state, sourceKey) {
  if (!state || !sourceKey || typeof tdEnvLocCacheParams !== 'function' || typeof tdEnvLocOptions !== 'function') return 0;
  var srcParams = null;
  try { srcParams = tdEnvLocCacheParams(state, sourceKey); } catch (_) { srcParams = null; }
  if (!srcParams) return 0;
  var srcEntry = _tdEnvForecastSourceEntryForParams(srcParams);
  if (!srcEntry) return 0;
  var opts = [];
  try { opts = tdEnvLocOptions(state) || []; } catch (_) { opts = []; }
  var n = 0;
  for (var i = 0; i < opts.length; i++) {
    var k = opts[i] && opts[i].key;
    if (!k || k === sourceKey) continue;
    var p = null;
    try { p = tdEnvLocCacheParams(state, k); } catch (_) { p = null; }
    if (!p) continue;
    if (!_tdEnvForecastNearby(srcParams, p, _TD_ENV_FORECAST_REUSE_KM)) continue;
    try {
      var own = readForecast(p);
      if (!own || own.state === 'none') own = readForecast(p, { method: 'getWeatherForecast' });
      if (own && own.state !== 'none') continue;
    } catch (_) { /* try alias */ }
    if (_tdEnvAliasNearbyForecast(state, k, p, { key: sourceKey, params: srcParams, entry: srcEntry })) n++;
  }
  return n;
}

/**
 * Give every trip place its OWN device copy when a nearby place's forecast
 * already covers it (the 50 km reuse rule).
 *
 * The fetch paths store one entry per CLUSTER anchor, which is the right cost
 * — but a chip/badge reads the place's own key, and a place that merely shares
 * the anchor's weather must still be able to resolve an entry of its own or it
 * reports "No forecast cached" over data the device holds. The per-place
 * missing check already aliases lazily when it paints; this runs the same rule
 * once after a cache pass so the copies exist for every surface, not only the
 * one that happened to repaint. Reuse is anchored on trip order (the first
 * place in a cluster wins), and a place with its own copy is left alone.
 */
globalThis.tdEnvAliasNearbyTripForecasts = function tdEnvAliasNearbyTripForecasts(state) {
  if (!state || typeof tdEnvLocOptions !== 'function' || typeof tdEnvLocCacheParams !== 'function') return 0;
  var opts = [];
  try { opts = tdEnvLocOptions(state) || []; } catch (_) { return 0; }
  var n = 0;
  for (var i = 0; i < opts.length; i++) {
    var key = opts[i] && opts[i].key;
    if (!key) continue;
    var params = null;
    try { params = tdEnvLocCacheParams(state, key); } catch (_) { params = null; }
    if (!params) continue;
    var src = _tdEnvForecastSharedFrom(state, key, params);
    if (!src) continue;
    try { if (_tdEnvAliasNearbyForecast(state, key, params, src)) n++; } catch (_) { /* best-effort */ }
  }
  return n;
};

/**
 * Is THIS trip location missing a device-cached forecast?
 *
 * Badge gate for the Conditions bar (user request: no cache + not stale →
 * warn on the place that has nothing, beside the ↻ that fetches it). One
 * rule so a chip and the status-row badge can never disagree:
 *
 *  - live weather only (demo / keyless installs never badge — AppCache only
 *    holds real RPC results, so every chip would otherwise warn);
 *  - a covering live payload for the SELECTED place counts as present even
 *    if the store key drifted (stale payloads still count — staleness is the
 *    header Stale badge's subject, not this one);
 *  - otherwise the AppCache entry is the measure: `readForecast` state
 *    `'none'` means nothing on the device; `'saved'`/`'outdated'` mean the
 *    forecast exists (outdated is stale, not missing);
 *  - a place that SHARES a forecast with another trip place within the 50 km
 *    reuse radius is covered, not missing — nearby places reuse the same
 *    forecast instead of requiring redundant requests;
 *  - a place with no coords to key on is only judged for the SELECTED
 *    location, through the same freshness state the bar already paints —
 *    an unmeasurable non-selected chip never invents a warning.
 *
 * A successful Refresh writes the store entry (cachedRpc → AppCache.put) and
 * repaints the card, so the badge clears on the next paint with no extra flag.
 */
globalThis.tdEnvLocForecastMissing = function tdEnvLocForecastMissing(state, key) {
  if (!state || !state.origin || !state.startDate) return false;
  if (typeof tdWeatherLive !== 'function' || !tdWeatherLive()) return false;
  if (state.forecastSource && state.forecastSource !== 'live') return false;
  key = key || tdEnvSelectedLocKey(state);
  var selKey = tdEnvSelectedLocKey(state);
  var w = (typeof window !== 'undefined') ? window : null;
  var wx = w ? w.__tdLastWeatherData : null;
  if (key === selKey && wx && typeof wx.temp === 'number'
      && !wx.isDemo && !wx.demo
      && typeof tdEnvPayloadCoversSelected === 'function'
      && tdEnvPayloadCoversSelected(state, wx)) {
    return false;
  }
  var params = tdEnvLocCacheParams(state, key);
  var hasStore = !!(w && w.AppCache && typeof w.AppCache.peek === 'function');
  if (params && hasStore) {
    try {
      var hasOwn = function (p) {
        try {
          if (!p || typeof readForecast !== 'function') return false;
          var r = readForecast(p);
          if (r && r.state !== 'none') return true;
          r = readForecast(p, { method: 'getWeatherForecast' });
          if (r && r.state !== 'none') return true;
        } catch (_) {}
        return false;
      };
      if (hasOwn(params)) return false;
      // The trip-wide envelope keys its route cells as { lat, lon } (no place
      // name) while a PLACE is keyed { lat, lon, name } — AppCache hashes the
      // args, so those are different entries. A destination the envelope had
      // already fetched therefore still read "No forecast cached" (user report
      // 2026-11-10: Ciudad Real → Madrid, destination badged though the trip
      // forecast covered both ends). Same coordinates = same weather cell.
      if (typeof params.lat === 'number' && typeof params.lon === 'number') {
        if (hasOwn({ lat: params.lat, lon: params.lon })) return false;
      }
      // Nothing under THIS place's own key — but a nearby trip place within the
      // 50 km reuse radius may hold a forecast copy good enough for this place.
      // Absence of the place's own entry is not absence of usable forecast.
      var _shared = _tdEnvForecastSharedFrom(state, key, params);
      if (_shared) {
        _tdEnvAliasNearbyForecast(state, key, params, _shared);
        return false;
      }
      // Fallback: any whole-trip forecast target/resolved location within reuse
      // distance (e.g. origin/destination 5 km apart) covers this place.
      try {
        if (typeof _tdEnvForecastNearby === 'function') {
          var _targets = [];
          try {
            if (typeof tdTripEnvelopeSamples === 'function' && typeof tdTripEnvelopeClusters === 'function') {
              var _samples = tdTripEnvelopeSamples(state) || [];
              var _clusters = _samples.length ? (tdTripEnvelopeClusters(_samples) || []) : [];
              for (var _ci = 0; _ci < _clusters.length; _ci++) {
                var _cl = _clusters[_ci];
                if (_cl && typeof _cl.lat === 'number' && typeof _cl.lon === 'number') _targets.push({ lat: _cl.lat, lon: _cl.lon });
              }
            }
          } catch (_) {}
          try {
            if (typeof tdResolveForecastLocation === 'function') {
              var _res = tdResolveForecastLocation(state);
              if (_res && typeof _res.lat === 'number') _targets.push(_res);
            }
          } catch (_) {}
          for (var _ti = 0; _ti < _targets.length; _ti++) {
            var _tp = _targets[_ti];
            if (!_tp || !_tdEnvForecastNearby(params, _tp, _TD_ENV_FORECAST_REUSE_KM)) continue;
            if (hasOwn(_tp) || (typeof _tp.lat === 'number' && typeof _tp.lon === 'number' && hasOwn({ lat: _tp.lat, lon: _tp.lon }))) {
              _tdEnvAliasNearbyForecast(state, key, params, { params: _tp, entry: _tdEnvForecastSourceEntryForParams(_tp) });
              return false;
            }
          }
        }
      } catch (_) {}
      return true;
    } catch (_) { return false; }
  }
  if (key !== selKey) return false;
  return typeof tdEnvFreshState === 'function' && tdEnvFreshState(state, wx) === 'none';
};;

// ── The trip's own places, each with its cached forecast ──
/**
 * One entry per TRIP place (start, finish, each stop) that has a device copy
 * of its forecast: `{ key, label, params, data }`.
 *
 * The card's headline numbers used to be the SELECTED place's payload alone,
 * so a 200 km trip summarised one end and called it the trip. The aggregate
 * below reads this list, and the refresh fetches every place it cannot answer
 * for, so "both forecasts, combined" is one rule instead of two surfaces
 * disagreeing about what the trip's weather is.
 */
globalThis.tdEnvTripPlaceForecasts = function tdEnvTripPlaceForecasts(state) {
  var out = [];
  if (!state) return out;
  var opts = (typeof tdEnvLocOptions === 'function') ? (tdEnvLocOptions(state) || []) : [];
  var seenKey = {};
  for (var i = 0; i < opts.length; i++) {
    var key = opts[i] && opts[i].key;
    if (!key || seenKey[key]) continue;
    seenKey[key] = true;
    var params = (typeof tdEnvLocCacheParams === 'function')
      ? tdEnvLocCacheParams(state, key) : null;
    if (!params) continue;
    try {
      var r = readForecast(params);
      var data = (r && r.data && typeof r.data === 'object') ? r.data : null;
      if (!data) continue;
      out.push({ key: key, label: (opts[i].label || ''), params: params, data: data });
    } catch (_) { /* an unreadable place contributes nothing, never a zero */ }
  }
  return out;
};;

// ── Trip-wide forecast coverage (what the ↻ control has to answer for) ──
// The rule above answers "does the place I am LOOKING at have a forecast".
// This answers the other question the refresh control owns: has the TRIP got
// one for every route cell it reads? The two are different facts — the shown
// place can be fresh while three route cells have nothing — and only the trip
// question can tell a refresh what is actually missing.

/**
 * AppCache params for ONE route cell, in the exact shape the envelope fetch
 * sends, so what the coverage check measures is what that fetch wrote.
 *
 * Deliberately NOT tdEnvLocCacheParams: that one keys a PLACE (coordinate +
 * name) for the chips and the Offline & freshness card. A route cell has no
 * place name, and measuring the named shape here would report every cell as
 * missing while the envelope was reading a real forecast.
 */
globalThis.tdEnvForecastCellParams = function tdEnvForecastCellParams(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  if (!isFinite(lat) || !isFinite(lon)) return null;
  return { lat: lat, lon: lon };
};;

/**
 * What the whole trip's forecast needs, per route cell:
 *   fresh   — a device copy inside its declared TTL;
 *   stale   — a copy that expired or aged out;
 *   missing — nothing on the device.
 * `gaps` is stale + missing: exactly what a refresh has to fetch, and nothing
 * more, so a second press costs nothing. `complete` is the one-word answer.
 *
 * A trip wholly past the forecast horizon is COMPLETE, not a gap: no fetch can
 * answer it (tdEnvFetchTripEnvelope returns seasonal normals without a call),
 * so demanding one would be a control that can only fail.
 */
globalThis.tdEnvTripForecastCoverage = function tdEnvTripForecastCoverage(state) {
  var out = { total: 0, fresh: 0, stale: 0, missing: 0, gaps: [], cells: [], complete: true };
  if (!state || typeof tdTripEnvelopeSamples !== 'function'
      || typeof tdTripEnvelopeClusters !== 'function') return out;
  var _startMs = Date.parse(state.startDate || '');
  var _leadDays = isFinite(_startMs) ? Math.floor((_startMs - Date.now()) / 86400000) : 0;
  var _horizon = (typeof TD_ENV_FORECAST_HORIZON_DAYS === 'number') ? TD_ENV_FORECAST_HORIZON_DAYS : 16;
  if (_leadDays > _horizon) { out.outOfHorizon = true; return out; }
  var samples = tdTripEnvelopeSamples(state);
  if (!samples.length) return out;
  var clusters = tdTripEnvelopeClusters(samples);
  out.total = clusters.length;
  for (var i = 0; i < clusters.length; i++) {
    var c = clusters[i];
    var params = tdEnvForecastCellParams(c.lat, c.lon);
    var stat = 'missing';
    if (params) {
      try {
        var r = readForecast(params, { method: 'getWeatherForecast' });
        stat = (r && r.state === 'saved') ? 'fresh'
          : ((r && r.state === 'outdated') ? 'stale' : 'missing');
      } catch (_) { stat = 'missing'; }
    }
    var cell = { key: c.key, lat: c.lat, lon: c.lon, params: params, state: stat,
      members: (c.members || []).length };
    out.cells.push(cell);
    if (stat === 'fresh') out.fresh++;
    else {
      if (stat === 'stale') out.stale++; else out.missing++;
      out.gaps.push(cell);
    }
  }
  out.complete = out.gaps.length === 0;
  return out;
};;

/**
 * Does the TRIP need a refresh? The gate for the card's ↻ control, beside the
 * place-level tdForecastRefreshAvailable — false when there is no transport to
 * fetch through, so the control can never be a dead click.
 */
globalThis.tdEnvTripForecastNeedsRefresh = function tdEnvTripForecastNeedsRefresh(state) {
  if (!state || !state.origin || !state.startDate) return false;
  if (state.forecastSource && state.forecastSource !== 'live') return false;
  if (typeof tdWeatherLive === 'function' && !tdWeatherLive()) return false;
  if (typeof window === 'undefined' || !window.API || typeof window.API.rpc !== 'function'
      || typeof window.cachedRpc !== 'function') return false;
  var cov = globalThis.tdEnvTripForecastCoverage(state);
  return cov.total > 0 && !cov.complete;
};;

/**
 * Refresh the TRIP's forecast from the card's one ↻ control.
 *
 * Scope is the coverage GAP — cells missing or stale — plus the place the card
 * is showing, through the card's own fetch path so the body, the window
 * aggregate and the freshness stamp all move with it. Cells with a fresh
 * device copy are not re-fetched: measuring first is the whole point, and it
 * makes a second press free.
 *
 * The envelope is recomputed afterwards with the client cache already holding
 * every cell, so that recompute costs no further network call — each cell
 * resolves from the entry the gap fetch just wrote.
 *
 * Resolves to the coverage measured AFTER (with `failed` = cells whose fetch
 * did not land), or null when there is no transport to fetch through.
 */
/**
 * Fetch ONE trip place's forecast and store it under that PLACE's own key.
 *
 * Deliberately not the shown-place pipeline: that one publishes the payload to
 * `__tdLastWeatherData` (the card's body), so reusing it for another place
 * would leave the card describing the place the user is not looking at. This
 * writes the device copy only — the destination chip and the combined ranges
 * read it back.
 */
globalThis.tdEnvFetchPlaceForecast = function tdEnvFetchPlaceForecast(state, key) {
  if (!state || typeof window === 'undefined') return Promise.resolve(false);
  var params = (typeof tdEnvLocCacheParams === 'function') ? tdEnvLocCacheParams(state, key) : null;
  if (!params || typeof params.lat !== 'number' || typeof params.lon !== 'number') return Promise.resolve(false);
  if (!window.API || typeof window.API.rpc !== 'function' || typeof window.cachedRpc !== 'function') {
    return Promise.resolve(false);
  }
  // 'auto' — the picked source answers (see API.resolveWeatherRpcArgs).
  return window.cachedRpc('getWeatherForecast', params, 'auto', false, { forceRefresh: true })
    .then(function (res) { return !!(res && !res.error && Array.isArray(res.days)); })
    .catch(function () { return false; });
};;

globalThis.tdEnvRefreshTripForecast = function tdEnvRefreshTripForecast(canvasEl, state) {
  if (!state || !state.origin) return null;
  if (state.forecastSource !== 'live') return null;
  if (typeof window === 'undefined' || !window.API || typeof window.API.rpc !== 'function'
      || typeof window.cachedRpc !== 'function') return null;
  // A CREATE TRIP must leave every trip place READABLE, not merely covered.
  // The route-cell fetch is deliberately one call per <=50 km cell, but the
  // card, the chips and the offline card all read a place's OWN cache key —
  // so the shared copy is written here, once, before the gap list is
  // measured. Without it the destination chip had no forecast after CREATE
  // TRIP even though the start point's forecast covered it (user report
  // 2026-11-17).
  try {
    if (typeof globalThis.tdEnvAliasNearbyTripForecasts === 'function') {
      globalThis.tdEnvAliasNearbyTripForecasts(state);
    }
  } catch (_) { /* the gap fetch below still runs */ }
  var cov = globalThis.tdEnvTripForecastCoverage(state);
  // The shown place first: it is what the card's body describes, and that path
  // owns the mirror write, the ↻ bookkeeping and the repaint.
  if (typeof tdRefreshForecastForLocation === 'function') {
    try { tdRefreshForecastForLocation(null, state, true); } catch (_) { /* best-effort */ }
  }
  // EVERY trip place without a copy of its own is fetched too. A route cell is
  // keyed { lat, lon } and a place { lat, lon, name }, so the cell fetch below
  // never satisfied the destination chip — pressing Refresh left the finish
  // reading "No forecast cached" over a trip forecast that covered both ends
  // (user report 2026-11-10: Ciudad Real → Madrid).
  var _selKey = (typeof tdEnvSelectedLocKey === 'function') ? tdEnvSelectedLocKey(state) : 'origin';
  var _placeKeys = [];
  try {
    var _opts = (typeof tdEnvLocOptions === 'function') ? (tdEnvLocOptions(state) || []) : [];
    for (var _oi = 0; _oi < _opts.length; _oi++) {
      var _k = _opts[_oi] && _opts[_oi].key;
      if (!_k || _k === _selKey) continue;
      if (typeof tdEnvLocForecastMissing === 'function' && tdEnvLocForecastMissing(state, _k)) {
        _placeKeys.push(_k);
      }
    }
  } catch (_) { /* the coverage fetch below still runs */ }
  var _placeFetches = _placeKeys.map(function (k) {
    return globalThis.tdEnvFetchPlaceForecast(state, k).then(function (ok) {
      if (ok) {
        try { _tdEnvAliasForecastToNearbyTripPlaces(state, k); } catch (_) {}
      }
      return ok;
    });
  });
  // A COMPLETE coverage is not "nothing to do": the trip-wide envelope — and
  // the score deductions and route hazards derived from it — is computed from
  // the same forecast, so a press must re-derive it or the cards beside the
  // conditions keep grading the previous fetch (user report: "if forecast is
  // updated, the trip score and risks should be updated too"). Only a trip with
  // no forecast cells at all has nothing to re-derive.
  if (!cov.total) return Promise.resolve(cov);
  var fetches = cov.gaps.map(function (cell) {
    return window.cachedRpc('getWeatherForecast', cell.params, 'auto', false, { forceRefresh: true })
      .then(function () { return true; })
      .catch(function () { return false; });
  });
  return Promise.all(fetches.concat(_placeFetches)).then(function (results) {
    var failed = 0;
    for (var i = 0; i < results.length; i++) { if (!results[i]) failed++; }
    var recomputed = (typeof tdEnvFetchTripEnvelope === 'function')
      ? tdEnvFetchTripEnvelope(state, { forceRefresh: true }) : null;
    return Promise.resolve(recomputed).then(function (env) {
      var post = globalThis.tdEnvTripForecastCoverage(state);
      post.failed = failed;
      post.envelope = env || null;
      // The ↻ control's own state is derived from this coverage, so the card is
      // re-derived rather than assumed — otherwise a successful refresh could
      // leave the chip saying the trip still has holes.
      try {
        var card = (typeof document !== 'undefined') ? document.querySelector('#td-canvas-env') : null;
        if (card && typeof tdRefreshEnvironmentPreview === 'function') {
          tdRefreshEnvironmentPreview(null, state, card);
        }
      } catch (_) { /* best-effort repaint */ }
      return post;
    });
  });
};;

// ── Canonical forecast location (cross-surface) ────────────────────────
// The Conditions card resolves its location with tdResolveForecastLocation()
// over the LIVE designer state. Every other forecast consumer (Forecast
// widget, Insights, Trip Score) has only the persisted trip draft, so it asks
// this ONE resolver instead — same selection key (envForecastLoc), same
// origin/home fallback chain — and the surfaces can no longer disagree about
// which place the forecast is for. Returns { key, label, payload } or null
// when there is no trip to resolve (no draft / no origin).
globalThis.tdForecastLocForDraft = function tdForecastLocForDraft(draft) {
  var d = draft || null;
  if (!d && typeof window !== 'undefined' && window.localStorage) {
    try {
      var raw = window.localStorage.getItem('td_shell_designer_draft');
      if (raw) d = JSON.parse(raw);
    } catch (_) { d = null; }
  }
  if (!d || !d.origin) return null;
  var key = (typeof tdEnvSelectedLocKey === 'function')
    ? tdEnvSelectedLocKey(d) : (d.envForecastLoc || 'origin');
  var label = (typeof tdEnvSelectedLocLabel === 'function')
    ? (tdEnvSelectedLocLabel(d, key) || d.originName || d.origin || '')
    : (d.originName || d.origin || '');
  var payload = null;
  if (typeof tdResolveForecastLocation === 'function') payload = tdResolveForecastLocation(d);
  return { key: key, label: label, payload: payload };
};;

// ── Trip Weather Envelope (docs/weather-providers.md) ──────────────
// The trip's OVERALL weather — coldest low, warmest high, peak wind and
// hazards — rather than a forecast per waypoint. Samples are spread evenly
// along the route, clustered at a 50 km reuse radius (close places cost one
// call), and read at each point's ETA day (so a multi-day trip is not today's
// weather projected forward).

// ── ONE publisher for the trip envelope ────────────────────────────
// `window.__tdTripEnvelope` has MORE readers than the card that paints it:
// the Trip Score charges one bounded deduction per trip-wide hazard and
// widens its weather band with this value. The envelope resolves
// ASYNCHRONOUSLY, after the first paint, so assigning the global alone left
// whichever score surface painted first holding its pre-envelope number for
// the rest of the session — the designer/briefing Conditions card and the
// Score widget beside it could then show two numbers for one trip (user
// report 2026-10-18: "again showing different scores"). Publishing through
// this ONE seam assigns the global AND announces the change, so every score
// surface repaints from the same value instead of trusting its mount-time read.
globalThis.tdPublishTripEnvelope = function tdPublishTripEnvelope(env) {
  var next = env || null;
  if (typeof window === 'undefined') return next;
  var prev = window.__tdTripEnvelope || null;
  window.__tdTripEnvelope = next;
  // Announce only a REAL change: the fetch path republishes on every render
  // pass, and a no-op announcement would re-render every score surface on each
  // one. Identity is the signal — the value is rebuilt per trip.
  if (prev === next) return next;
  try {
    if (typeof window.CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('td:trip-envelope-updated'));
    }
  } catch (_) { /* a listener fault must never break the publish */ }
  return next;
};

globalThis.tdEnvRenderEnvelope = function tdEnvRenderEnvelope(card) {
  if (!card || typeof card.querySelector !== 'function') return;
  // The score card reads the SAME envelope (one bounded deduction per
  // trip-wide hazard). It is painted before the envelope resolves, so this is
  // the moment that number becomes true — repaint it here, from the state the
  // render pipeline last used for THIS card, so the Conditions card and the
  // Score widget cannot show two numbers for one trip.
  try {
    var _envNow = (typeof window !== 'undefined' && window.__tdTripEnvelope) ? window.__tdTripEnvelope : null;
    // Only when the envelope is NEWER than the one the score was painted
    // with: the render pipeline calls this on every pass, and re-rendering an
    // unchanged score would run the canonical scorer twice per paint.
    if (card.__tdEnvState && typeof tdEnvRenderTripScore === 'function' &&
        card.querySelector('#td-env-score-card') &&
        (card.__tdEnvScoreEnvelope || null) !== _envNow) {
      tdEnvRenderTripScore(card, card.__tdEnvState);
    }
  } catch (_) { /* the envelope row below still renders */ }
  var row = card.querySelector('#td-env-envelope');
  var list = card.querySelector('#td-env-envelope-list');
  if (!row || !list) return;
  var env = (typeof window !== 'undefined') ? window.__tdTripEnvelope : null;
  // Show when there are real readings OR an honest normals fallback. A
  // completed trip (checked in at the last sample) still renders its label.
  if (!env || (!(env.samples > 0) && env.basis !== 'normals' && env.basis !== 'complete')) {
    row.hidden = true;
    list.textContent = '';
    return;
  }
  var t = (typeof tdI18nText === 'function')
    ? tdI18nText
    : function (key, fallback) { return fallback || key; };
  var sum = (typeof tdTripEnvelopeSummary === 'function') ? tdTripEnvelopeSummary(env) : null;
  if (!sum) { row.hidden = true; return; }
  // WHICH SCOPE this line is speaking to. On the WHOLE-TRIP scope the hero row
  // directly above already states that window's temp range, peak wind and rain
  // amount, so repeating them here made one band state one fact twice (user
  // request 2026-11-10: "remove duplication"). The envelope is the only place
  // that can state the basis, the samples beyond the horizon, the reused
  // forecasts, the near-day band and a remaining-route re-anchor — so on that
  // scope it keeps those notes and drops the readings. Nothing of its own left
  // = pure repetition, so the row is hidden.
  var _scopeState = card.__tdEnvState || null;
  var _windowScope = false;
  if (_scopeState && typeof tdEnvPreviewIsNow === 'function'
      && typeof tdEnvPreviewDayIndex === 'function') {
    _windowScope = !tdEnvPreviewIsNow(_scopeState) && tdEnvPreviewDayIndex(_scopeState) < 0;
  }
  var parts = ['\uD83E\uDDED ' + t('designer.env.envelope.title', 'Whole trip')];
  // Any fact the hero cannot state makes this line worth keeping on the
  // window scope; without one it is a restatement of the row above.
  var _hasNote = false;
  if (!_windowScope) {
    parts.push(sum.tempText, '\uD83D\uDCA8 ' + sum.windText);
    // Peak precipitation AMOUNT on the route, beside the wind it falls with —
    // mm per 3h block, the same unit the Conditions tile and the risk rows use.
    // Omitted entirely when no reading states one (never "0 mm").
    if (sum.precipText) parts.push('\uD83D\uDCA7 ' + sum.precipText);
  }
  if (sum.basis !== 'forecast') { parts.splice(1, 0, sum.basisLabel); _hasNote = true; }
  if (sum.reanchored) { parts.push('\uD83D\uDCCD ' + sum.reanchoredLabel); _hasNote = true; }
  // The envelope's HAZARDS are deliberately NOT printed here (v2 dedupe):
  // tdEnvDeriveRisks already folds every one of them into the ONE warning
  // list (with its own "… on the route" copy), so joining them onto this
  // line made the same hazard a parallel statement of a fact the risk card
  // owns — two statements, two sources, one card. The footnote keeps the
  // readings only (the route-wide range, peak wind, basis, out-of-range).
  var text = parts.join(' \u00B7 ');
  if (sum.outOfRange > 0 && sum.basis !== 'complete') {
    text += ' \u00B7 ' + t('designer.env.envelope.outOfRange', '{n} beyond forecast')
      .replace('{n}', String(sum.outOfRange));
    _hasNote = true;
  }
  // The reuse rule is stated, not silent: when places are close enough to
  // share one forecast the footnote says so, because a range computed from a
  // single place's weather looks identical to one computed from four.
  if (sum.shared > 0 && sum.basis !== 'complete') {
    text += ' \u00B7 ' + sum.sharedLabel;
    _hasNote = true;
  }
  // …and so is the confidence tier, but only where it changes what a reader
  // would do: when the far days sit outside the near-window band, the range
  // above is NOT the one the packing list was built from, and saying so is the
  // difference between a stated limitation and a silent one.
  if (sum.farWider) {
    text += ' \u00B7 ' + sum.nearLabel;
    _hasNote = true;
  }
  if (_windowScope && !_hasNote) {
    // Notes are the whole content on this scope; with none there is nothing to
    // say that the hero has not already said.
    list.textContent = '';
    row.hidden = true;
    return;
  }
  list.textContent = text;
  row.hidden = false;
};;

// Bounded multi-cell fetch → aggregate → window.__tdTripEnvelope. One
// getWeatherForecast call per UNIQUE grid cell (≤ the sample cap), all
// through the cached RPC path. Guarded by a trip signature so re-renders
// don't refetch the same trip.
globalThis.tdEnvFetchTripEnvelope = function tdEnvFetchTripEnvelope(state, opts) {
  opts = opts || {};
  if (!state) return null;
  if (typeof tdTripEnvelopeSamples !== 'function') return null;
  var samples = tdTripEnvelopeSamples(state);
  if (!samples.length) {
    if (typeof tdPublishTripEnvelope === 'function') tdPublishTripEnvelope(null);
    else if (typeof window !== 'undefined') window.__tdTripEnvelope = null;
    return null;
  }
  var total = samples[samples.length - 1].distKm || 0;
  // `startDate` is part of the trip this envelope describes: its day
  // attribution is anchored to the start date (TripEnvelopeService._startDate)
  // and its seasonal-normals branch reads `state.startDate` explicitly. It was
  // missing from this signature, so moving the start date returned the
  // PREVIOUS envelope — which then fed the score's hazard deductions
  // (ActiveTripView reads `draft.tripEnvelope.hazards`), so the trip score
  // could describe the old window while the weather said otherwise. A cache key
  // that omits an input is the whole bug; the route geometry is unchanged here
  // precisely because the user only moved the date.
  var sig = [state.routeId || '', state.destination || '', samples.length, total.toFixed(1),
    typeof state.durationDays === 'number' ? state.durationDays : 1,
    String(state.startDate || '')].join('|');
  if (typeof window !== 'undefined') {
    if (!opts.forceRefresh && window.__tdTripEnvelopeKey === sig) {
      // Already resolved for this trip, or a fetch for it is in flight.
      if (window.__tdTripEnvelope) return window.__tdTripEnvelope;
      if (window.__tdTripEnvelopePending) return null;
    }
    window.__tdTripEnvelopeKey = sig;
    window.__tdTripEnvelopePending = true;
  }
  // Whole trip past the forecast horizon (S3): no fetch can answer, so fall
  // back to seasonal normals — labelled as normals, never as a forecast.
  // Skipping the call keeps a far-out trip free and avoids extending the last
  // known day (which would be a fabrication).
  var _startMs = Date.parse(state.startDate || '');
  var _leadDays = isFinite(_startMs) ? Math.floor((_startMs - Date.now()) / 86400000) : 0;
  var _horizon = (typeof TD_ENV_FORECAST_HORIZON_DAYS === 'number') ? TD_ENV_FORECAST_HORIZON_DAYS : 16;
  if (_leadDays > _horizon && typeof tdTripEnvelopeSeasonalNormals === 'function') {
    var _nrm = tdTripEnvelopeSeasonalNormals(state, samples);
    var _out = tdTripEnvelopeResolve(null, _nrm);
    if (typeof tdPublishTripEnvelope === 'function') tdPublishTripEnvelope(_out);
    else if (typeof window !== 'undefined') window.__tdTripEnvelope = _out;
    if (typeof window !== 'undefined') {
      window.__tdTripEnvelopePending = false;
    }
    try {
      var _card = (typeof document !== 'undefined') ? document.querySelector('#td-canvas-env') : null;
      if (_card && typeof tdEnvRenderEnvelope === 'function') tdEnvRenderEnvelope(_card);
    } catch (_) { /* best-effort render */ }
    return _out;
  }
  // Cluster BEFORE fetching (the 50 km reuse rule): places close enough to
  // share one forecast cost one call, and a cluster is fetched at its ANCHOR's
  // own coordinates — the exact point the cluster key names, so the entry is
  // reproducible and the next render (and the next app run) hits it.
  var clusters = (typeof tdTripEnvelopeClusters === 'function')
    ? tdTripEnvelopeClusters(samples) : [];
  var clusterOfSample = {};
  for (var ci = 0; ci < clusters.length; ci++) {
    for (var cm = 0; cm < clusters[ci].members.length; cm++) {
      clusterOfSample[clusters[ci].members[cm]] = clusters[ci];
    }
  }
  if (typeof window === 'undefined' || !window.API || typeof window.API.rpc !== 'function'
      || typeof window.cachedRpc !== 'function') {
    // No RPC path available (offline bootstrap, test sandbox): clear the
    // in-flight flag so a later call with a live API can still fetch.
    if (typeof window !== 'undefined') window.__tdTripEnvelopePending = false;
    return null;
  }
  var fetches = clusters.map(function (cluster) {
    // No `ttl` override: the DECLARED policy for the weather reads (6h,
    // js/rpc-cache-policy.mjs) is the entry's lifetime, and it is also what the
    // offline copy is measured against. A 900s override here wrote a 15-minute
    // entry for the payload the whole card renders, so a route cell went stale
    // (and was re-fetched, and read as outdated by the Offline & freshness card)
    // a quarter of an hour after it landed, hours before its policy said so.
    return window.cachedRpc('getWeatherForecast', { lat: cluster.lat, lon: cluster.lon }, 'auto', false)
      .then(function (res) { return { key: cluster.key, days: (res && Array.isArray(res.days)) ? res.days : [] }; })
      .catch(function () { return { key: cluster.key, days: [] }; });
  });
  return Promise.all(fetches).then(function (results) {
    var daysByCluster = {};
    for (var r = 0; r < results.length; r++) daysByCluster[results[r].key] = results[r].days;
    var entries = samples.map(function (s, idx) {
      var cluster = clusterOfSample[idx] || null;
      var days = (cluster && daysByCluster[cluster.key]) || [];
      var dayIndex = tdTripEnvelopeEtaDay(state, s.distKm, total);
      // Reuse is LABELLED, never silent: a sample whose forecast came from
      // another place says which place, and how many places share it. A reader
      // can then tell "two nodes, one forecast" from "two nodes, two forecasts"
      // — the difference that used to be invisible.
      var sharedWith = (cluster && cluster.members.length > 1) ? cluster.members.length - 1 : 0;
      var anchor = (cluster && cluster.members.length > 1) ? samples[cluster.members[0]] : null;
      // The lead-time tier rides on the entry: 'actionable' while the day is
      // close enough that a change would still change a decision, 'watch' past
      // that. The aggregate splits the band on it, so the far days keep their
      // place in the whole-trip range and hazards and stay out of the band the
      // gear checklist is built from.
      var tier = (typeof tdTripEnvelopeLeadTier === 'function')
        ? tdTripEnvelopeLeadTier(state, dayIndex) : 'actionable';
      return {
        lat: s.lat, lon: s.lon, name: s.name, distKm: s.distKm,
        clusterKey: cluster ? cluster.key : '',
        sharedWith: sharedWith,
        sharedFrom: anchor ? (anchor.name || '') : '',
        dayIndex: dayIndex,
        tier: tier,
        reading: tdTripEnvelopeReadingFromDay(days[dayIndex])
      };
    });
    // Same hazard thresholds the Quick Risks card uses (TD_WT_HAZ) so the
    // envelope can never contradict the rest of the Conditions card.
    var env = tdTripEnvelopeAggregate(entries, TD_WT_HAZ);
    // Partial coverage (S4): real figures for the in-range days, normals fill
    // the honest note — basis 'mixed', never an extension of the last day.
    var _normals = (typeof tdTripEnvelopeSeasonalNormals === 'function')
      ? tdTripEnvelopeSeasonalNormals(state, samples) : null;
    var _resolved = (typeof tdTripEnvelopeResolve === 'function')
      ? tdTripEnvelopeResolve(env, _normals) : env;
    if (typeof tdPublishTripEnvelope === 'function') tdPublishTripEnvelope(_resolved);
    else if (typeof window !== 'undefined') window.__tdTripEnvelope = _resolved;
    if (typeof window !== 'undefined') {
      window.__tdTripEnvelopePending = false;
    }
    try {
      var card = (typeof document !== 'undefined') ? document.querySelector('#td-canvas-env') : null;
      if (card && typeof tdEnvRenderEnvelope === 'function') tdEnvRenderEnvelope(card);
    } catch (_) { /* best-effort render */ }
    return _resolved;
  });
};;

globalThis.tdEnvComputeBestTimes = function tdEnvComputeBestTimes(sun, state) {
  if (!sun || !state.startDate) return null;
  var start = new Date(state.startDate);
  var dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };
  return { depart: fmt(sun.sunrise + 15), arrive: fmt(sun.sunset - 30) };
};;

/**
 * ONE answer to "how many calendar days does this trip touch", from the trip's
 * ACTUAL start → end date, not the stored fractional duration.
 *
 * This count is the trip's shape, and it drives THREE things that must never
 * disagree: how many day chips the strip renders, which day indices are valid
 * selections (tdEnvPreviewDayIndex), and whether the card summarises a window
 * at all (tdEnvWindowAggregate). An overnight plan — start 23:33, end 08:25,
 * durationDays ≈ 0.37 — spans TWO calendar days, so it gets two chips and a
 * two-day window summary. Reading `ceil(durationDays)` instead answers 1, and
 * the All chip then showed a single current temperature with no min/max even
 * though D1 and D2 were sitting right above it (user report). Always 1 for a
 * trip with no usable start/end date.
 */
globalThis.tdEnvCalendarDayCount = function tdEnvCalendarDayCount(state) {
  if (!state || !state.startDate) return 1;
  var start = new Date(state.startDate);
  if (isNaN(start.getTime())) return 1;
  var end = (typeof globalThis.tdTripEndDate === 'function') ? globalThis.tdTripEndDate(state) : null;
  if (!end || isNaN(end.getTime())) {
    // No end resolvable: fall back to the stored duration, rounded UP, so a
    // multi-day plan is still treated as multi-day.
    var dur = (typeof state.durationDays === 'number' && isFinite(state.durationDays)) ? state.durationDays : 1;
    return Math.max(1, Math.ceil(dur));
  }
  var startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  var endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.max(1, Math.round((endDay - startDay) / 86400000) + 1);
};

/** Local calendar-day key "YYYY-MM-DD" for a Date, or null. */
globalThis.tdEnvDateKey = function tdEnvDateKey(d) {
  if (!d || isNaN(d.getTime())) return null;
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0');
};;

/**
 * The payload day that describes a TRIP DATE — resolved BY DATE, not by array
 * position. Returns null when the payload has no day for that date.
 *
 * The weather call is made by LOCATION only (the RPC carries no dates), so the
 * payload's days[] is a forecast FROM TODAY: the WeatherService stamps each day
 * `dt = current.dt + i * 86400`, so days[0] is today, NOT the trip's first day.
 * Reading days[0] for the window therefore summarised the wrong days as soon as
 * the trip started later than today — a 2-day trip starting tomorrow printed
 * today's range, identical to starting today (measured in the served app:
 * "1–28°C" for both), which is exactly the report "I change the start day and
 * the temp doesn't change". Matching each trip date to the payload day that
 * carries it is what makes the window describe the trip the user actually set.
 * A date past the forecast horizon resolves to null and contributes nothing —
 * never another day's numbers wearing this date's label.
 *
 * `positionalIndex` is the last-resort read for a payload that dates NO day at
 * all: one that cannot say what day it is can only be read in order (the demo
 * and seasonal generators build their days from today, which is the premise
 * they are for). A payload that dates ANY of its days is read by date only — a
 * dated payload that is missing this trip's date means the forecast does not
 * reach it, and guessing a neighbouring day there would be the old bug again.
 */
globalThis.tdEnvPayloadDayFor = function tdEnvPayloadDayFor(wxRaw, dateKey, positionalIndex) {
  var days = (wxRaw && Array.isArray(wxRaw.days)) ? wxRaw.days : [];
  var want = dateKey ? String(dateKey).slice(0, 10) : null;
  var anyDated = false;
  var positional = null;
  for (var i = 0; i < days.length; i++) {
    var d = days[i];
    if (!d || typeof d !== 'object') continue;
    var key = (typeof d.dateKey === 'string' && d.dateKey)
      ? d.dateKey.slice(0, 10)
      : ((typeof d.dt === 'number' && isFinite(d.dt))
          ? globalThis.tdEnvDateKey(new Date(d.dt * 1000))
          : null);
    if (key) {
      anyDated = true;
      if (want && key === want) return d;
    }
    if (positionalIndex != null && i === positionalIndex) positional = d;
  }
  return anyDated ? null : positional;
};;

globalThis.tdEnvWindowAggregate = function tdEnvWindowAggregate(state, wxRaw, wxAll, extraPayloads) {
  // Multi-day window summary (user requirement): for trips spanning 2+ days
  // the Conditions banner switches to a window aggregate — coldest low,
  // warmest high and peak wind across the whole window, plus a date range
  // label ("Aug 23–27"). Real per-day data comes from the raw weather
  // payload's days[] (actualLow/actualHigh/peak.wind), each trip date matched
  // to the payload day that CARRIES it — days[0] is today, not the trip's first
  // day (tdEnvPayloadDayFor); when that is unavailable (demo/seasonal payloads
  // without a days array) the current payload anchors a ± range and the
  // seasonal sample covers the last-resort case, so the line never reads "—".
  // Returns null for single-day trips.
  //
  // That refusal is this function's own scope, not a ruling on every surface:
  // it answers the MULTI-day window summary, from each day's own
  // actualLow/High, and one calendar day has no multi-day summary to give. The
  // strip keeps NOW and TRIP on a one-day trip (user request: "if it's a daytrip
  // we still need to show the NOW and TRIP tabs"), and the TRIP scope's window
  // range for a trip that does NOT cross midnight is built from that window's
  // own hourly slots instead (WeatherHazards.aggregateSubDayWeather, read in
  // inspector.mjs) — so TRIP states a low→high range at every trip length while
  // NOW stays the live current reading. The tabs stay distinct either way: they
  // differ in the caption, the wind/rain tiles and the hazard list even where
  // the headline temperature range coincides.
  if (!state || !state.startDate) return null;
  // The trip's CALENDAR span, from the shared resolver — NOT ceil(durationDays).
  // A 23:33 → 08:25 overnight is durationDays ≈ 0.37, so the old read answered
  // 1, refused to summarise, and the All chip showed one bare temperature with
  // no min/max while the strip above it offered D1 and D2.
  var daysCount = (typeof globalThis.tdEnvCalendarDayCount === 'function')
    ? globalThis.tdEnvCalendarDayCount(state)
    : Math.max(1, Math.ceil(typeof state.durationDays === 'number' ? state.durationDays : 1));
  if (daysCount < 2) return null;
  var start = new Date(state.startDate);
  if (isNaN(start.getTime())) return null;
  var lows = [], highs = [], winds = [], gusts = [], rains = [], hums = [], precips = [];
  // The window's coldest feels-like and worst UV: the two readings the Details
  // condition strip states from its SCOPE (Cold / Very Cold / UV). Collected
  // here, in the ONE window aggregate, so those pills widen from the trip's own
  // hours instead of quoting the card's live current reading.
  var feels = [], uvis = [];
  // Trip Dialed Real Feel extremes: collected from the SAME slots the air
  // readings come from, so the banner's real feel names this scope's value
  // instead of falling back to the current observation's.
  var minEffective = null, effectiveMeta = null;
  // EVERY trip place contributes: two ends 200 km apart are two weather cells,
  // so the window's cold→warm, wind and rain are the RANGE across them — not
  // one end's numbers wearing the whole trip's label (user report 2026-11-10).
  var _payloads = [wxRaw];
  if (Array.isArray(extraPayloads)) {
    for (var _xp = 0; _xp < extraPayloads.length; _xp++) {
      var _cand = (extraPayloads[_xp] && extraPayloads[_xp].data)
        ? extraPayloads[_xp].data : extraPayloads[_xp];
      if (_cand && typeof _cand === 'object' && _payloads.indexOf(_cand) === -1) {
        _payloads.push(_cand);
      }
    }
  }
  var _collectEffective = function (s) {
    if (!s || typeof s.effectiveC !== 'number' || !isFinite(s.effectiveC)) return;
    if (minEffective == null || s.effectiveC < minEffective) {
      minEffective = s.effectiveC;
      effectiveMeta = (s.effectiveMeta && typeof s.effectiveMeta === 'object') ? s.effectiveMeta : null;
    }
  };
  var _collectDay = function (d) {
    // BY DATE, not by array position: payload days[0] is TODAY, so a trip that
    // starts later than today must not be summarised from days[0] (see
    // tdEnvPayloadDayFor).
    if (!d) return;
    if (typeof d.actualLow === 'number') lows.push(d.actualLow);
    if (typeof d.actualHigh === 'number') highs.push(d.actualHigh);
    var w = null;
    if (d.peak && typeof d.peak.wind === 'number') w = d.peak.wind;
    else if (d.start && typeof d.start.wind === 'number') w = d.start.wind;
    if (w != null) winds.push(w);
    // Tile ranges (user request): every metric becomes a range for
    // multi-day trips. Per-day slot values (start/peak/cold — the canonical
    // WeatherSlot shape: wind km/h, rain = precipitation probability %,
    // humidity %) feed min/max across the window.
    var daySlots = [d.start, d.peak, d.cold].filter(function (s) { return s && typeof s === 'object'; });
    for (var si = 0; si < daySlots.length; si++) {
      var s = daySlots[si];
      if (typeof s.wind === 'number') winds.push(s.wind);
      if (typeof s.gust === 'number') gusts.push(s.gust);
      if (typeof s.rain === 'number') rains.push(s.rain);
      if (typeof s.humidity === 'number') hums.push(s.humidity);
      if (typeof s.feel === 'number') feels.push(s.feel);
      if (typeof s.uvi === 'number') uvis.push(s.uvi);
      _collectEffective(s);
      // Amount per 3h block, a PEAK across the window (only a high is a
      // warning — "at least it did not rain much" is not one).
      if (typeof s.precipMm === 'number') precips.push(s.precipMm);
    }
    // The day's HOURLY blocks too: start/peak/cold are three moments, and the
    // heaviest 3h block of a wet day rarely lands on one of them.
    if (Array.isArray(d.hourly)) {
      for (var hpi = 0; hpi < d.hourly.length; hpi++) {
        var _hp = d.hourly[hpi];
        var _hpSlot = (_hp && _hp.slot && typeof _hp.slot === 'object') ? _hp.slot : _hp;
        if (_hpSlot && typeof _hpSlot.precipMm === 'number') precips.push(_hpSlot.precipMm);
        if (_hpSlot && typeof _hpSlot.gust === 'number') gusts.push(_hpSlot.gust);
        if (_hpSlot && typeof _hpSlot.feel === 'number') feels.push(_hpSlot.feel);
        if (_hpSlot && typeof _hpSlot.uvi === 'number') uvis.push(_hpSlot.uvi);
        _collectEffective(_hpSlot);
      }
    }
  };
  for (var i = 0; i < daysCount; i++) {
    var _dayKey = globalThis.tdEnvDateKey(new Date(start.getTime() + i * 86400000));
    for (var _pp = 0; _pp < _payloads.length; _pp++) {
      _collectDay(globalThis.tdEnvPayloadDayFor(_payloads[_pp], _dayKey, i));
    }
  }
  var lo = null, hi = null, wind = null;
  var windLo = null, windHi = null, rainLo = null, rainHi = null, humLo = null, humHi = null, precipMm = null;
  if (precips.length) precipMm = Math.max.apply(null, precips);
  if (lows.length && highs.length) {
    lo = Math.min.apply(null, lows);
    hi = Math.max.apply(null, highs);
  }
  if (winds.length) { wind = Math.max.apply(null, winds); windLo = Math.min.apply(null, winds); windHi = Math.max.apply(null, winds); }
  if (rains.length) { rainLo = Math.min.apply(null, rains); rainHi = Math.max.apply(null, rains); }
  if (hums.length) { humLo = Math.min.apply(null, hums); humHi = Math.max.apply(null, hums); }
  var gustHi = gusts.length ? Math.max.apply(null, gusts) : null;
  if (lo == null && wxAll && typeof wxAll.temp === 'number') { lo = wxAll.temp - 8; hi = wxAll.temp + 5; }
  if (lo == null) {
    // Deterministic seasonal fallback (same formula as the inspector's
    // seasonal sample) across each day of the window.
    var d0 = new Date(start.getFullYear(), 0, 0);
    lo = Infinity; hi = -Infinity;
    for (var k = 0; k < daysCount; k++) {
      var day = new Date(start.getTime() + k * 86400000);
      var doy = Math.floor((day - d0) / 86400000);
      var season = Math.sin((doy - 80) / 365 * 2 * Math.PI);
      var avg = Math.round(8 + season * 10);
      lo = Math.min(lo, avg - 8);
      hi = Math.max(hi, avg + 5);
    }
  }
  if (wind == null && wxAll && typeof wxAll.wind === 'number') wind = wxAll.wind;
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var end = new Date(start.getTime() + (daysCount - 1) * 86400000);
  var dateRange = months[start.getMonth()] + ' ' + start.getDate() + '–'
    + (end.getMonth() === start.getMonth() ? '' : months[end.getMonth()] + ' ') + end.getDate();
  return {
    dateRange: dateRange,
    lo: Math.round(lo),
    hi: Math.round(hi),
    wind: wind != null ? Math.round(wind) : null,
    windLo: windLo != null ? Math.round(windLo) : null,
    windHi: windHi != null ? Math.round(windHi) : null,
    // Peak gust across the window, `null` when no day states one.
    gustHi: gustHi != null ? Math.round(gustHi) : null,
    rainLo: rainLo != null ? Math.round(rainLo) : null,
    rainHi: rainHi != null ? Math.round(rainHi) : null,
    // Peak precipitation AMOUNT in the scope (mm per 3h), `null` when the
    // payload states none — never 0, which would read as "measured dry".
    precipMm: precipMm,
    humLo: humLo != null ? Math.round(humLo) : null,
    humHi: humHi != null ? Math.round(humHi) : null,
    // The window's coldest feels-like and worst UV index, `null` when no day
    // row in the window states one (the strip then falls back rather than
    // inventing a reading).
    feelLo: feels.length ? Math.round(Math.min.apply(null, feels)) : null,
    effective: minEffective != null ? Math.round(minEffective) : null,
    effectiveMeta: effectiveMeta,
    uviHi: uvis.length ? Math.max.apply(null, uvis) : null,
    // `days` is the SCOPE's own day count: > 1 means the whole trip window
    // (the All chip), 1 means ONE selected day. Callers switch their copy on
    // it rather than on a second flag — and tdEnvDayAggregate returns 1.
    days: daysCount
  };
};;

/**
 * The day strip's EXPLICIT selection as a 0-based TRIP-day index, or -1 when
 * the card is showing the whole window (the All chip, or a single-day trip).
 *
 * ONE resolver for the scope, so the chip highlight, the conditions card and
 * the hazard window can never disagree about which day is on screen: the
 * selection is validated against the trip's own day count (a stored day that
 * belongs to a previous trip / falls outside the window is dropped, exactly as
 * tdEnvPreviewDate always did) and then handed back as an index.
 */
/**
 * Is the conditions card on the NOW scope? "Now" is the live current reading
 * at the card's own location — the realtime slot wxAll is built from — and is
 * deliberately NOT a day and NOT the trip window, so it needs its own flag: -1
 * from tdEnvPreviewDayIndex already means "the whole window", which is exactly
 * the state a user on Now must NOT trigger (the window would replace the
 * current reading with a multi-day min/max).
 *
 * Preview-only, like _tdEnvPreviewDay: it never touches the trip's real dates.
 */
globalThis.tdEnvPreviewIsNow = function tdEnvPreviewIsNow(state) {
  if (!state || !state.startDate) { globalThis._tdEnvPreviewNow = false; return false; }
  if (globalThis._tdEnvPreviewNow !== true) return false;
  // The day index is the ONE scope authority, so a day always wins a tie. The
  // chip handlers clear the other flag on every tap, but a flag can also be
  // left set by an earlier session state (or set directly), and "Now + day 2"
  // has no reading: with the flag honoured the card would show the current
  // reading while the chip highlighted day 2 — the exact chip/value
  // disagreement this resolver exists to prevent.
  if (typeof globalThis.tdEnvPreviewDayIndex === 'function'
      && globalThis.tdEnvPreviewDayIndex(state) >= 0) {
    globalThis._tdEnvPreviewNow = false;
    return false;
  }
  return true;
};

globalThis.tdEnvPreviewDayIndex = function tdEnvPreviewDayIndex(state) {
  if (!state || !state.startDate) { globalThis._tdEnvPreviewDay = null; return -1; }
  var raw = globalThis._tdEnvPreviewDay;
  // On Now there is no day selection to resolve — the flag owns the scope.
  if (!raw) return -1;
  var tripDay = String(state.startDate).slice(0, 10);
  var pDay = String(raw).slice(0, 10);
  var t0 = new Date(tripDay + 'T00:00:00');
  var p0 = new Date(pDay + 'T00:00:00');
  if (isNaN(t0.getTime()) || isNaN(p0.getTime())) { globalThis._tdEnvPreviewDay = null; return -1; }
  // The trip's calendar span, from the shared resolver — the SAME count the
  // strip renders chips from and the window aggregate summarises over, so a
  // chip can never exist for a day the card refuses to narrow to.
  var days = (typeof globalThis.tdEnvCalendarDayCount === 'function')
    ? globalThis.tdEnvCalendarDayCount(state)
    : 1;
  var diff = Math.round((p0 - t0) / 86400000);
  if (diff < 0 || diff >= days) { globalThis._tdEnvPreviewDay = null; return -1; }
  return diff;
};;

/**
 * ONE day of the trip window, in the SAME shape tdEnvWindowAggregate returns —
 * so a caller switches SCOPE (All ⇄ a day) without switching shape.
 *
 * Reads that day's own slots AND its hourly list (the hourly entries are what
 * describe a day's real spread; start/peak/cold alone are three moments), and
 * names the day's condition from its peak slot (the representative moment),
 * falling back to the first slot that carries one.
 *
 * Returns null when the payload cannot describe that day (no days[], a
 * demo/seasonal payload, or a date past the forecast horizon) — the caller
 * then leaves the card un-narrowed rather than borrowing another day's numbers
 * or a window range that would be mislabelled as this day's.
 *
 * The index is TRIP-relative (see tdEnvPreviewDayIndex); the DAY it names is
 * resolved by date (tdEnvPayloadDayFor), because the payload's days[] starts at
 * today and the trip need not.
 */
globalThis.tdEnvDayAggregate = function tdEnvDayAggregate(state, wxRaw, wxAll, dayIndex, extraPayloads) {
  var idx = Math.floor(Number(dayIndex));
  if (!isFinite(idx) || idx < 0) return null;
  var start = new Date(state.startDate);
  if (isNaN(start.getTime())) return null;
  var dayDate = new Date(start.getTime() + idx * 86400000);
  // EVERY trip place describes this day too (two ends 200 km apart are two
  // weather cells), so the day's cold→warm and peaks are the RANGE across them.
  var _payloads = [wxRaw];
  if (Array.isArray(extraPayloads)) {
    for (var _xp = 0; _xp < extraPayloads.length; _xp++) {
      var _cand = (extraPayloads[_xp] && extraPayloads[_xp].data)
        ? extraPayloads[_xp].data : extraPayloads[_xp];
      if (_cand && typeof _cand === 'object' && _payloads.indexOf(_cand) === -1) {
        _payloads.push(_cand);
      }
    }
  }
  var day = null;
  var lows = [], highs = [], winds = [], gusts = [], rains = [], hums = [], precips = [];
  var firstCond = '';
  var minEffective = null, effectiveMeta = null;
  var push = function (s) {
    if (!s || typeof s !== 'object') return;
    if (typeof s.temp === 'number') { lows.push(s.temp); highs.push(s.temp); }
    if (typeof s.wind === 'number') winds.push(s.wind);
    if (typeof s.gust === 'number') gusts.push(s.gust);
    if (typeof s.rain === 'number') rains.push(s.rain);
    if (typeof s.humidity === 'number') hums.push(s.humidity);
    if (typeof s.precipMm === 'number') precips.push(s.precipMm);
    if (typeof s.effectiveC === 'number' && isFinite(s.effectiveC)) {
      if (minEffective == null || s.effectiveC < minEffective) {
        minEffective = s.effectiveC;
        effectiveMeta = (s.effectiveMeta && typeof s.effectiveMeta === 'object') ? s.effectiveMeta : null;
      }
    }
    if (!firstCond && s.condition) firstCond = String(s.condition);
  };
  var _collectDay = function (d) {
    if (!d) return;
    push(d.start);
    push(d.peak);
    push(d.cold);
    var hours = Array.isArray(d.hourly) ? d.hourly : [];
    for (var hi = 0; hi < hours.length; hi++) {
      var entry = hours[hi];
      push((entry && entry.slot && typeof entry.slot === 'object') ? entry.slot : entry);
    }
    // The day's own high/low describe the day even when its slots do not carry
    // a temperature (some payloads keep the numbers on the day only).
    if (typeof d.actualLow === 'number') lows.push(d.actualLow);
    if (typeof d.actualHigh === 'number') highs.push(d.actualHigh);
  };
  for (var _pp = 0; _pp < _payloads.length; _pp++) {
    var _d = globalThis.tdEnvPayloadDayFor(_payloads[_pp], globalThis.tdEnvDateKey(dayDate), idx);
    if (!_d) continue;
    if (!day) day = _d;
    _collectDay(_d);
  }
  if (!day) return null;
  if (!lows.length && !highs.length && !winds.length && !rains.length && !hums.length) return null;
  var lo = null, hi = null, windLo = null, windHi = null;
  var rainLo = null, rainHi = null, humLo = null, humHi = null, precipMm = null;
  if (lows.length) { lo = Math.min.apply(null, lows); hi = Math.max.apply(null, lows); }
  if (highs.length) { hi = (hi == null) ? Math.max.apply(null, highs) : Math.max(hi, Math.max.apply(null, highs)); }
  if (winds.length) { windLo = Math.min.apply(null, winds); windHi = Math.max.apply(null, winds); }
  if (rains.length) { rainLo = Math.min.apply(null, rains); rainHi = Math.max.apply(null, rains); }
  if (precips.length) precipMm = Math.max.apply(null, precips);
  if (hums.length) { humLo = Math.min.apply(null, hums); humHi = Math.max.apply(null, hums); }
  var gust = gusts.length ? Math.max.apply(null, gusts) : null;
  if (lo == null && wxAll && typeof wxAll.temp === 'number') lo = Math.round(wxAll.temp);
  if (hi == null && wxAll && typeof wxAll.temp === 'number') hi = Math.round(wxAll.temp);
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return {
    dateRange: dayDate ? months[dayDate.getMonth()] + ' ' + dayDate.getDate() : '',
    lo: lo != null ? Math.round(lo) : null,
    hi: hi != null ? Math.round(hi) : null,
    wind: windHi != null ? Math.round(windHi) : null,
    windLo: windLo != null ? Math.round(windLo) : null,
    windHi: windHi != null ? Math.round(windHi) : null,
    rainLo: rainLo != null ? Math.round(rainLo) : null,
    rainHi: rainHi != null ? Math.round(rainHi) : null,
    precipMm: precipMm,
    // The day's peak gust, `null` when its slots never stated one.
    gustHi: gust != null ? Math.round(gust) : null,
    humLo: humLo != null ? Math.round(humLo) : null,
    humHi: humHi != null ? Math.round(humHi) : null,
    effective: minEffective != null ? Math.round(minEffective) : null,
    effectiveMeta: effectiveMeta,
    // The day's own representative condition — its PEAK slot (the moment the
    // day is about), else the first slot that carries one — so a narrowed card
    // stops captioning this day with the payload's CURRENT weather.
    condition: (day.peak && day.peak.condition) ? String(day.peak.condition) : firstCond,
    days: 1
  };
};;

/* ONE resolver for "which slice of the forecast is on screen".
 *
 * The Conditions card states a SCOPE — the NOW reading, one selected day, the
 * whole trip window, or a trip whose window fits inside one calendar day — and
 * every number on it (banner range, wind/rain tiles, hazards) is that scope's.
 * Any other surface that quotes the same numbers has to resolve the SAME scope
 * from the SAME payload, or it quotes a different moment: the Details condition
 * strip read `getWeatherData().current` directly and printed Min 19 / Max 20
 * under a banner that said 12–19, and its pills never moved when the day chip or
 * the start date changed (user report 2026-10-18).
 *
 * Returns { wxRaw, dayIdx, isNow, scopeAgg, subDayAgg }. Callers keep their own
 * payload choice (the card only feeds a payload that covers the selected
 * location) and pass the unified CURRENT reading as wxAll — it is the last
 * fallback for a payload that carries no per-day numbers.
 *
 * `opts.tripScope` asks for the WHOLE TRIP regardless of the card's own chip:
 * the day / NOW selection is the CARD's scope, and a surface that states what
 * the trip will be like (the Details condition strip's Min/Max/Windy/Rainy/UV
 * pills) must not start describing one tap's moment — a strip on NOW printed the
 * live reading while the pack beside it stated the trip's band (user request:
 * "the min and max temp (and the rest of the pills) should be related to the
 * whole trip, not just NOW").
 */
globalThis.tdEnvScopeAggregate = function tdEnvScopeAggregate(state, wxRaw, wxAll, opts) {
  var out = { wxRaw: wxRaw || null, dayIdx: -1, isNow: false, scopeAgg: null, subDayAgg: null };
  if (!state) return out;
  var tripScope = !!(opts && opts.tripScope);
  out.dayIdx = tripScope ? -1 : ((typeof globalThis.tdEnvPreviewDayIndex === 'function')
    ? globalThis.tdEnvPreviewDayIndex(state) : -1);
  out.isNow = tripScope ? false : ((typeof globalThis.tdEnvPreviewIsNow === 'function')
    ? globalThis.tdEnvPreviewIsNow(state) : false);
  // NOW has no aggregate at all: a current observation has no min/max, so a
  // window or day range here would be a fact about other moments wearing this
  // one's label.
  if (wxAll && !out.isNow && typeof globalThis.tdEnvDayAggregate === 'function'
      && typeof globalThis.tdEnvWindowAggregate === 'function') {
    // The OTHER trip places, so every range on the card describes the trip and
    // not just the place it happens to have selected.
    var _placePayloads = (typeof globalThis.tdEnvTripPlaceForecasts === 'function')
      ? globalThis.tdEnvTripPlaceForecasts(state) : [];
    out.scopeAgg = (out.dayIdx >= 0)
      ? globalThis.tdEnvDayAggregate(state, wxRaw, wxAll, out.dayIdx, _placePayloads)
      : globalThis.tdEnvWindowAggregate(state, wxRaw, wxAll, _placePayloads);
    // A selected day the payload cannot describe leaves the scope UN-narrowed
    // (the caller's own values) rather than borrowing another day's numbers or
    // a window range that would be mislabelled as this day's.
  }

  // THE TRIP WINDOW'S OWN HOURS — the scope a plan actually occupies.
  //
  // The gate is the window's LENGTH (< one day), not whether it stays inside one
  // calendar day. Keying it on `startKey === endKey` meant any short plan that
  // CROSSED MIDNIGHT (a 22:12 → 00:36 walk, 2h24m) fell through to the multi-day
  // day-band summary and the card quoted the whole day's 12–20°C while the trip
  // occupies 15–18°C (user report 2026-10-18: "the trip's conditions are not
  // taking into account the short window we have here — it shows the conditions
  // for the whole day"). Every in-window slot of every calendar day the window
  // touches now feeds ONE aggregate.
  //
  // A plan of a day or MORE keeps the day-band summary: there the whole-day
  // figures ARE the reading, and an hours aggregate over 72+ slots would hide
  // the night/day swing a multi-day trip is planned around.
  //
  // The window comes from the SAME end resolver the rest of the app uses
  // (tdTripEndDate: sunset-aware for a 1-day plan, the overnight end for an
  // overnight one), NOT start + durationDays — for durationDays 1 that formula
  // runs a full 24h into the next morning and would summarise the night.
  // …and only for the TRIP scope. The window's own hours answer "what will this
  // trip be like", which is not the NOW reading (a current observation has no
  // window to summarise) and not a selected DAY (that day's band is the
  // reading). Computing it for those scopes let the window override what the
  // chip said was on screen — measured: the NOW tile printed the window's
  // warmest in-window hour (19°C) instead of the payload's 15°C, so moving the
  // trip's START TIME changed the temperature under the Now chip (user report:
  // "the NOW temperature is the now temperature — it shouldn't change").
  if (state.startDate && wxAll && !out.isNow && out.dayIdx < 0
      && typeof globalThis.tdTripEndDate === 'function'
      && typeof globalThis.tdEnvPayloadDayFor === 'function') {
    var _wh = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
    var _start = new Date(state.startDate);
    var _end = globalThis.tdTripEndDate(state);
    var _spanMs = (_end && !isNaN(_end.getTime()) && !isNaN(_start.getTime()))
      ? (_end.getTime() - _start.getTime()) : 0;
    // A PLAN THAT FITS INSIDE ONE CALENDAR DAY ENDS ITS RANGE AT SUNSET (user
    // request 2026-11: "make the trip window's end respect sunset for 1-day
    // plans when computing its range"). A sub-day plan is stored as start +
    // hours, so a 16:00 five-hour walk read a window that ran to 21:00 and
    // aggregated the dark hours it will never be out in. The TRIP's scheduled
    // end is not touched — other surfaces state it and the plan is the user's —
    // only the RANGE this card summarises stops at daylight's end, exactly as
    // the durationDays-1 branch of tdTripEndDate already does for a day trip.
    // Midnight-crossing plans are untouched by construction: the clamp requires
    // the same calendar day.
    if (_spanMs > 0 && _spanMs < 86400000
        && _start.getDate() === _end.getDate()
        && _start.getMonth() === _end.getMonth()
        && _start.getFullYear() === _end.getFullYear()
        && typeof globalThis.tdComputeSunTimes === 'function') {
      var _sunDay = globalThis.tdComputeSunTimes(_start);
      var _setMin = (_sunDay && typeof _sunDay.sunset === 'number' && isFinite(_sunDay.sunset))
        ? _sunDay.sunset : null;
      if (_setMin != null) {
        var _setAt = new Date(_start.getFullYear(), _start.getMonth(), _start.getDate(),
          Math.floor(_setMin / 60), Math.round(_setMin % 60), 0, 0);
        if (_setAt.getTime() > _start.getTime() && _setAt.getTime() < _end.getTime()) {
          _end = _setAt;
          _spanMs = _end.getTime() - _start.getTime();
        }
      }
    }
    if (_wh && _spanMs > 0 && _spanMs < 86400000
        && typeof _wh.filterHourlySlotsInWindow === 'function'
        && typeof _wh.aggregateSubDayWeather === 'function') {
      var _win = {
        startMs: _start.getTime(),
        endMs: _end.getTime(),
        startKey: globalThis.tdEnvDateKey(_start),
        endKey: globalThis.tdEnvDateKey(_end),
        subDay: true,
      };
      // Resolved BY DATE, day by day: payload days[0] is TODAY, so a trip that
      // starts tomorrow must not filter tomorrow's window against today's
      // hours — and a window crossing midnight has slots in BOTH days, each
      // resolved against its own key (resolveSlotWhen reads the key, not the
      // slot's position).
      var _slots = [];
      var _cursor = new Date(_start.getFullYear(), _start.getMonth(), _start.getDate());
      var _lastDay = new Date(_end.getFullYear(), _end.getMonth(), _end.getDate());
      for (var _di = 0; _di < 4 && _cursor.getTime() <= _lastDay.getTime(); _di++) {
        var _dayKey = globalThis.tdEnvDateKey(_cursor);
        var _pDay = globalThis.tdEnvPayloadDayFor(wxRaw, _dayKey, _di);
        if (_pDay && Array.isArray(_pDay.hourly) && _pDay.hourly.length) {
          var _inWin = _wh.filterHourlySlotsInWindow(_pDay.hourly, _win, _dayKey);
          if (_inWin && _inWin.length) _slots = _slots.concat(_inWin);
        }
        _cursor = new Date(_cursor.getFullYear(), _cursor.getMonth(), _cursor.getDate() + 1);
      }
      if (_slots.length) out.subDayAgg = _wh.aggregateSubDayWeather(_slots);
      // THE WINDOW'S FIRST MOMENT IS OFTEN ALREADY UNDERWAY. Hourly slots sit
      // on the hour (11:00, 12:00…), so a window that opens at 10:44 has no
      // slot until 11:00 and its range started an hour late: the card read
      // "7–11°C" under the Trip chip while the Now chip beside it read 4°C
      // (user report 2026-11: "the NOW time and date should be included in the
      // trip window … I expect in this case to see 4-11º"). The live current
      // reading IS the window's own first slot, so fold it in whenever now is
      // inside the window — never when the window is still ahead, where it
      // would be a fact about this instant wearing the plan's label.
      //
      // The same fold applies to the WIND and RAIN tiles, which resolve from
      // this aggregate too (windLo/windHi, rainLo/rainHi after the merge below):
      // a window starting midway through the 10:00 hour quoted "9–34 km/h" and
      // "58–70%" beside a Now tile reading 4 km/h and 0% (user request 2026-11:
      // "also fold the live wind and rain readings into the trip window's
      // tiles"). One reading per scope is the rule this whole seam exists for —
      // if the current observation is in the window, it is one of the window's
      // numbers, not a neighbour that disagrees with it.
      if (out.subDayAgg && wxAll) {
        var _nowMs = Date.now();
        // …but only when the payload has NO slot of its own for this hour. If
        // the forecast states the current hour, that slot IS the reading for
        // it: folding the live observation on top of it would widen a window
        // the provider already described (and let a stale current value — the
        // payload's `current` and its hourly block are fetched from different
        // endpoints — outvote the hours actually in the window).
        var _nowHourStart = Math.floor(_nowMs / 3600000) * 3600000;
        var _hourSlotMs = function (s) {
          if (!s || typeof s !== 'object') return null;
          var dt = (typeof s.dt === 'number') ? s.dt
            : ((s.slot && typeof s.slot.dt === 'number') ? s.slot.dt : null);
          if (dt == null || !isFinite(dt)) return null;
          // Hourly slots carry epoch SECONDS; a payload that already hands over
          // milliseconds must not be read as 1970.
          return (dt > 1e12) ? dt : dt * 1000;
        };
        var _hourCovered = false;
        for (var _hsi = 0; _hsi < _slots.length; _hsi++) {
          var _sms = _hourSlotMs(_slots[_hsi]);
          if (_sms != null && _sms >= _nowHourStart && _sms < _nowHourStart + 3600000) {
            _hourCovered = true;
            break;
          }
        }
        if (!_hourCovered && _start.getTime() <= _nowMs && _nowMs <= _end.getTime()) {
          var _nextAgg = Object.assign({}, out.subDayAgg);
          var _num = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
          var _foldUp = function (key, v) {
            var cur = _num(_nextAgg[key]);
            _nextAgg[key] = (cur == null) ? v : Math.max(cur, v);
          };
          var _foldDown = function (key, v) {
            var cur = _num(_nextAgg[key]);
            _nextAgg[key] = (cur == null) ? v : Math.min(cur, v);
          };
          var _t0 = _num(wxAll.temp);
          if (_t0 != null) { _foldDown('tempMin', _t0); _foldUp('tempMax', _t0); }
          // `wind` is the aggregate's PEAK and `windMin` its low (the same pair
          // the merge below reads). A provider that states no wind leaves both
          // alone rather than inventing a 0.
          var _w0 = _num(wxAll.wind);
          if (_w0 != null) { _foldDown('windMin', _w0); _foldUp('wind', _w0); }
          // Rain is the tile's PROBABILITY %, and the current observation is the
          // same number the Now chip prints (0 when the provider's current
          // endpoint states no pop) — folding it keeps the two chips agreeing
          // instead of letting the window quote a 58% low under a 0% Now.
          var _r0 = _num(wxAll.rain);
          if (_r0 != null) { _foldDown('rainMin', _r0); _foldUp('rain', _r0); }
          out.subDayAgg = _nextAgg;
        }
      }
    }
  }
  // A short plan that crosses midnight ALSO has a day-band aggregate (two
  // calendar days), and the window's own hours must outrank it: the band
  // describes the days, the plan describes the hours it occupies. The window's
  // caption (`days`, `dateRange`) is kept — only the readings are replaced.
  if (out.scopeAgg && out.subDayAgg) {
    var _h = out.subDayAgg;
    var _r = function (v) { return (typeof v === 'number' && isFinite(v)) ? Math.round(v) : null; };
    out.scopeAgg = Object.assign({}, out.scopeAgg, {
      lo: _r(_h.tempMin), hi: _r(_h.tempMax),
      windLo: _r(_h.windMin), windHi: _r(_h.wind),
      rainLo: _r(_h.rainMin), rainHi: _r(_h.rain),
      precipMm: (typeof _h.precipMm === 'number') ? _h.precipMm : out.scopeAgg.precipMm,
      gustHi: (typeof _h.gust === 'number') ? Math.round(_h.gust) : out.scopeAgg.gustHi,
      feelLo: (typeof _h.feel === 'number') ? Math.round(_h.feel) : out.scopeAgg.feelLo,
      effective: (_h.effective != null) ? _h.effective : out.scopeAgg.effective,
      effectiveMeta: (_h.effectiveMeta && typeof _h.effectiveMeta === 'object') ? _h.effectiveMeta : out.scopeAgg.effectiveMeta,
      uviHi: (typeof _h.uvi === 'number') ? _h.uvi : out.scopeAgg.uviHi,
    });
  }
  // THE DAY THE WINDOW OCCUPIES — the last scope left for a TRIP that fits
  // inside one calendar day.
  //
  // tdEnvWindowAggregate refuses a single-day window by design (it answers the
  // MULTI-day summary), and the sub-day aggregate below needs the payload's
  // hourly blocks to actually reach the window. When they do not — a window
  // that opened before the payload's first block, a forecast whose hourly list
  // starts at the current hour, a provider that states day bands only — BOTH
  // aggregates were null, and the card printed the live CURRENT reading under
  // the TRIP chip: byte-identical to the NOW chip, in the one place whose job
  // is to say which reading is on screen (user report: "the now and trip window
  // are currently showing the same data"). The day the trip occupies is then
  // the only reading left that is about the window rather than about this
  // instant, and it is the SAME rule a multi-day trip already follows: the day
  // band's cold→warm across the window's days. The sub-day branch above still
  // outranks it whenever the window's own hours exist, so a short window that
  // the forecast can describe keeps quoting those hours and not the whole day.
  if (!out.scopeAgg && !out.subDayAgg && !out.isNow && out.dayIdx < 0 && wxAll
      && typeof globalThis.tdEnvDayAggregate === 'function'
      && typeof globalThis.tdEnvCalendarDayCount === 'function'
      && globalThis.tdEnvCalendarDayCount(state) === 1) {
    out.scopeAgg = globalThis.tdEnvDayAggregate(state, wxRaw, wxAll, 0);
  }
  return out;
};

/* Day NAME for a date-bearing label (recommended start / return pills). It
 * NAMES the day — '' for today (a bare clock time is unambiguous), "tomorrow"
 * for the next day, otherwise the short calendar date ("Sep 19") — and never
 * a COUNTDOWN: "in 2 days 15:38" read as a duration rather than as the day the
 * return belongs to, while a multi-day trip's recommendation is exactly that
 * day (user request: "recommended return tomorrow at 15:38"). */
globalThis.tdEnvRelativeDayLabel = function tdEnvRelativeDayLabel(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var diff = Math.round((day.getTime() - today.getTime()) / 86400000);
  if (diff <= 0) return '';
  if (diff === 1) return tdI18nText('designer.env.day.tomorrow', 'tomorrow');
  var locale = (typeof window !== 'undefined' && window.__tripDesignerLocale === 'es') ? 'es-ES' : 'en-US';
  try {
    return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  } catch (_) {
    return String(d.getDate()) + '/' + String(d.getMonth() + 1);
  }
};;

globalThis.tdEnvGradeValue = function tdEnvGradeValue(el, value, type) {
  if (!el || typeof value !== 'number') return;
  el.classList.add(type === 'temp' ? 'td-env-temp-grad' : 'td-env-wind-grad');
};;

/**
 * Condition → icon for the Conditions banner. ONE map, because the banner's
 * caption and its icon must never disagree: the caption is the payload's
 * condition, the window's "variable conditions" line, or a SELECTED day's own
 * condition (tdEnvDayAggregate), and each of those has to paint the glyph that
 * goes with it. Unknown/empty conditions fall back to the generic weather
 * glyph the banner has always shown.
 */
globalThis.tdEnvCondIcon = function tdEnvCondIcon(cond) {
  var c = String(cond == null ? '' : cond);
  if (c === 'Rain') return '🌧️';
  if (c === 'Snow') return '🌨️';
  if (c === 'Thunderstorm') return '⛈️';
  if (c === 'Clouds') return '☁️';
  return '☀️';
};;

// Canonical weather-hazard thresholds for the Quick Risks card — keep in
// sync with WT_HAZ in WeatherTimelineWidget.mjs (the single engine behind
// the forecast hazard cards + timeline). The risks card must never claim a
// weather hazard the 5-day forecast does not show (user request), so the
// wind/rain/heat/freeze lines reuse the SAME thresholds + text as the
// forecast surfaces instead of the advisory engine's softer tiers (e.g.
// "Breezy ≥ 15 km/h" never appears on a forecast card). Wind/rain are
// effort-blind; heat/cold are re-graded per trip via
// activityAdjustedThresholds (user decision 2026-09) — the card may be
// STRICTER than the 5-day forecast for an intense activity (a 34° hike is
// severe, a 30° run is severe) while the generic forecast card stays at
// the 36° baseline.
var TD_WT_HAZ = { rainHeavy: 60, windHigh: 40, freeze: 0, rainSevere: 80, windSevere: 45, freezeSevere: -3, heatHigh: 30, heatSevere: 36,
  // Precipitation AMOUNT, mm per 3h block — a different question from the
  // probability above: a 20% chance of 12 mm soaks a route that an 80% chance
  // of 0.4 mm never will. Same numbers as TD_ENV_HAZ.precipMm in envelope.mjs,
  // the Active Trip's PRECIP_THRESH.MM and WeatherTimelineWidget's WT_HAZ.
  precipHeavy: 5, precipSevere: 12 };

/**
 * Precipitation amount as a NUMBER string: "8", "0.4". One decimal only where
 * it changes the reading — "8.0 mm" claims a precision a 3h forecast block
 * does not have, and the Conditions tile is narrow. '' for zero/absent so a
 * caller can omit the whole suffix instead of printing "0 mm".
 */
function _tdMmText(mm) {
  var v = Number(mm);
  if (!isFinite(v) || v <= 0) return '';
  return String(v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
}

// Advisory icons the Insights/AT engines use for WEATHER-derived rows.
// When the canonical window hazards can be computed from the env payload
// these rows are replaced by the canonical ones (dedupe against the
// 5-day forecast); non-weather advisories (seasonal/lunar) stay.
// Includes the heat/cold FACE emoji (🥵 U+1F975, 🥶 U+1F976) and ⛈️
// (U+26C8+FE0F) — the AT heat advisory uses 🥵 and leaked past this list
// as a duplicate un-windowed HIGH row next to the canonical after-trip MED
// row (user report: same 36°C heatwave shown twice, HIGH + after-trip).
var TD_WEATHER_ADV_ICON = /(?:\uD83D\uDEA9|\uD83C\uDF2C\uFE0F|\uD83C\uDF43|\uD83E\uDDCA|\u2744\uFE0F|\uD83C\uDF21\uFE0F|\u2600\uFE0F|\uD83C\uDF27\uFE0F|\uD83D\uDCA7|\uD83D\uDD76\uFE0F|\u2601\uFE0F|\uD83C\uDF0A|\uD83E\uDD75|\uD83E\uDD76|\u26C8\uFE0F)/;

/** True when an advisory row is weather-derived (icon classified). */
globalThis.tdEnvIsWeatherAdvisory = function tdEnvIsWeatherAdvisory(a) {
  return !!(a && TD_WEATHER_ADV_ICON.test(String(a.icon || '')));
};;

/**
 * Canonical weather hazards for the trip's own window (user request: the
 * risks card must agree with the 5-day forecast, and for Quick Trips only
 * the hours actually spent out count). Walks the env payload's days[]
 * (hourly slots with { temp, rain, wind } + time/dt) for the trip day(s)
 * and applies the SAME WT_HAZ thresholds + text as forecastDayHazard — a
 * wind spike at 03:00 or just after the return time never shows for a
 * 2h evening trip. Returns an array of { icon, label, severity } rows or
 * null when the payload cannot answer (no usable days/hourly → callers
 * fall back to the advisory seams).
 */
globalThis.tdEnvWeatherRisks = function tdEnvWeatherRisks(state, wxRaw) {
  try {
    if (!state || !state.startDate || !wxRaw || typeof wxRaw !== 'object' ||
        !Array.isArray(wxRaw.days) || !wxRaw.days.length) return null;
    if (!tdEnvPayloadCoversSelected(state, wxRaw)) return null;
    var previewDate = (typeof tdEnvPreviewDate === 'function' && tdEnvPreviewDate(state)) || state.startDate;
    var start = new Date(previewDate);
    if (isNaN(start.getTime())) return null;
    var dur = (typeof state.durationDays === 'number' && isFinite(state.durationDays)) ? state.durationDays : 1;
    var dayCount = Math.max(1, Math.ceil(dur));
    // When a specific day is selected in the day strip, show risks for that
    // single day only — not the full trip duration.
    var _previewExplicit = typeof _tdEnvPreviewDay !== 'undefined' && _tdEnvPreviewDay;
    if (_previewExplicit) dayCount = 1;
    // Activity-aware heat/cold grading (user decision 2026-09): intense
    // effort drops the heat-SEVERE line (hike 34° / run 30°) and raises
    // the cold line. Wind/rain stay on the shared baselines. Falls back
    // to the baselines when WeatherHazards (or an intensity) is absent.
    var _whAdj = (typeof window !== 'undefined' && window.WeatherHazards
      && typeof window.WeatherHazards.activityAdjustedThresholds === 'function')
      ? window.WeatherHazards.activityAdjustedThresholds(tdIntensityFor(state))
      : { heatMed: 30, heatSevere: 36, coldMed: 0, coldSevere: -3 };
    // Quick Trip (< 1 day): hazards only count inside the actual clock
    // window [start, start + duration]. Whole-day trips read the whole day
    // (same as the forecast day cards).
    var bounds = null;
    if (dur > 0 && dur < 1) {
      bounds = { startMs: start.getTime(), endMs: start.getTime() + dur * 86400000 };
    }
    var startDateStr = start.getFullYear() + '-' + String(start.getMonth() + 1).padStart(2, '0') + '-' + String(start.getDate()).padStart(2, '0');
    var dayIdx = -1;
    for (var di = 0; di < wxRaw.days.length; di++) {
      var dd = wxRaw.days[di];
      if (!dd || typeof dd.dt !== 'number') continue;
      var dDate = new Date(dd.dt * 1000);
      var dStr = dDate.getFullYear() + '-' + String(dDate.getMonth() + 1).padStart(2, '0') + '-' + String(dDate.getDate()).padStart(2, '0');
      if (dStr === startDateStr) { dayIdx = di; break; }
    }
    if (dayIdx < 0) dayIdx = 0; // payload day 0 = trip day (fetch-day trips)
    // Never report risks for days already elapsed (user request): a trip
    // whose start date falls before today — or a day-strip chip for a past
    // day — must not surface weather hazards that can no longer affect the
    // outing. Trip days are compared on the calendar date (DST-safe month
    // overflow via the Date constructor), and the loop stays in trip-day
    // order so the remaining rows read in order of appearance.
    var todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    var baseDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    var rows = [];
    var anyWindow = false;
    var sawHours = false;
    // Multi-day trips name the day each hazard belongs to (user request):
    // "Hot day up to 30°C" on a 3-day trip is unactionable without knowing
    // WHICH day runs hot. The tag is the calendar day itself ('Tue 17',
    // locale-aware), not an index, so it lines up with the When pill's date
    // range and the day strip. Single-day trips keep the tag empty — there
    // is nothing to disambiguate.
    var multiDay = dayCount > 1;
    var dayTag = function (k) {
      if (!multiDay) return '';
      var d = new Date(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate() + k);
      var locale = (typeof window !== 'undefined' && window.__tripDesignerLocale === 'es') ? 'es-ES' : 'en-US';
      try {
        var out = d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' });
        if (out) return out;
      } catch (_) { /* fall through to the indexed label */ }
      return tdI18nText('designer.env.risk.dayN', 'Day {n}').replace('{n}', String(k + 1));
    };
    var append = function (ico, text, red, day) {
      rows.push({
        icon: ico,
        label: String(text).replace(/<\/?b>/g, ''),
        severity: red ? 'high' : 'med',
        day: day || ''
      });
    };
    for (var k = 0; k < dayCount; k++) {
      var tripDayMs = new Date(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate() + k).getTime();
      if (tripDayMs < todayStart.getTime()) continue; // past day — never show
      var day = wxRaw.days[dayIdx + k];
      if (!day || typeof day !== 'object') continue;
      var hours = Array.isArray(day.hourly) ? day.hourly : [];
      if (!hours.length) continue;
      sawHours = true;
      // Scoped candidates (Quick Trip): keep only hourly entries whose
      // timestamp falls inside the trip window. Fall back to the full day
      // when the payload has no usable dt (mock/manual shapes) or when no
      // block falls inside the window (trip before the forecast horizon).
      var cand = hours;
      var outWinHours = [];
      if (bounds) {
        var inWin = [];
        for (var hi = 0; hi < hours.length; hi++) {
          var hd = hours[hi];
          var dtNum = (hd && typeof hd.dt === 'number') ? hd.dt
            : (hd && hd.slot && typeof hd.slot.dt === 'number') ? hd.slot.dt : null;
          if (dtNum != null && dtNum * 1000 >= bounds.startMs && dtNum * 1000 < bounds.endMs) {
            inWin.push(hd);
          } else if (dtNum != null) {
            outWinHours.push(hd);
          }
        }
        if (inWin.length) { cand = inWin; anyWindow = true; }
      }
      // Fold the chosen hour set (same math as the timeline forecast-day
      // hazard engine): peak rain %, peak wind km/h, coldest temp, hottest
      // temp + their clock hours.
      var rainPeak = -1, rainH = '', windPeak = -1, windH = '', hot = null, hotH = '', cold = null, coldH = '';
      var precipPeak = null, precipH = '';
      for (var ci = 0; ci < cand.length; ci++) {
        var he = cand[ci];
        var s = (he && he.slot && typeof he.slot === 'object') ? he.slot : he;
        if (!s) continue;
        var tStr = (he && (he.time || (he.slot && he.slot.time))) || '';
        var hh = String(tStr).slice(0, 2);
        if (!/^\d{2}$/.test(hh)) hh = String(ci < 10 ? '0' + ci : ci);
        var t = (typeof s.temp === 'number') ? s.temp : null;
        var r = (typeof s.rain === 'number') ? s.rain : 0;
        var g = (typeof s.wind === 'number') ? s.wind : 0;
        if (r > rainPeak) { rainPeak = r; rainH = hh + ':00'; }
        if (g > windPeak) { windPeak = g; windH = hh + ':00'; }
        if (typeof s.precipMm === 'number' && (precipPeak === null || s.precipMm > precipPeak)) {
          precipPeak = s.precipMm;
          precipH = hh + ':00';
        }
        if (t !== null) {
          if (hot === null || t > hot) { hot = t; hotH = hh + ':00'; }
          if (cold === null || t < cold) { cold = t; coldH = hh + ':00'; }
        }
      }
      var _dayTag = dayTag(k);
      // Localized through the designer i18n seam (tdI18nFmt) so the Quick
      // Risks card follows the interface language (user report: hazards
      // stayed English after a language switch).
      // The chance and the VOLUME are two answers, and the row states
      // whichever the payload supports: a heavy-rain row carries its mm when
      // the block measured one ("… up to 85% around 14:00 · 8 mm"), and a
      // block that is unlikely but heavy gets its own volume row instead of
      // borrowing a probability it does not have. Never a 0 mm suffix — that
      // is the absence of an amount, not a dry hour.
      var _mmTxt = (precipPeak != null && precipPeak > 0)
        ? tdI18nFmt('designer.env.mm', '{mm} mm', { mm: _tdMmText(precipPeak) })
        : '';
      if (rainPeak >= TD_WT_HAZ.rainHeavy) append('🌧️',
        tdI18nFmt('designer.env.risk.rainHeavy', 'Heavy rain up to {n}% around {t}',
          { n: rainPeak, t: rainH }) + (_mmTxt ? ' \u00B7 ' + _mmTxt : ''),
        rainPeak >= TD_WT_HAZ.rainSevere, _dayTag);
      else if (precipPeak != null && precipPeak >= TD_WT_HAZ.precipHeavy) append('🌧️',
        tdI18nFmt('designer.env.risk.precipVol', 'Heavy rain volume up to {mm} around {t}',
          { mm: _mmTxt, t: precipH }), precipPeak >= TD_WT_HAZ.precipSevere, _dayTag);
      if (windPeak >= TD_WT_HAZ.windHigh) append('💨',
        tdI18nFmt('designer.env.risk.windHigh', 'High gusts to {n} km/h around {t}',
          { n: windPeak, t: windH }), windPeak >= TD_WT_HAZ.windSevere, _dayTag);
      if (cold !== null && cold <= _whAdj.coldMed) append('🥶',
        tdI18nFmt('designer.env.risk.freeze', 'Freezing low of {n}°C near {t}',
          { n: Math.round(cold), t: coldH }), cold <= _whAdj.coldSevere, _dayTag);
      if (hot !== null && hot >= _whAdj.heatMed) append('🥵',
        tdI18nFmt(hot >= _whAdj.heatSevere ? 'designer.env.risk.heatwave' : 'designer.env.risk.hotday',
          hot >= _whAdj.heatSevere ? 'Heatwave up to {n}°C around {t}' : 'Hot day up to {n}°C around {t}',
          { n: Math.round(hot), t: hotH }),
        hot >= _whAdj.heatSevere, _dayTag);

      // Out-of-window hazards for sub-day trips: append as secondary informational rows
      // (severity: 'med') so late storms or extreme temperatures are visible if delayed.
      if (bounds && outWinHours.length) {
        var oRainPeak = -1, oRainH = '', oWindPeak = -1, oWindH = '', oHot = null, oHotH = '', oCold = null, oColdH = '';
        for (var oi = 0; oi < outWinHours.length; oi++) {
          var ohe = outWinHours[oi];
          var os = (ohe && ohe.slot && typeof ohe.slot === 'object') ? ohe.slot : ohe;
          if (!os) continue;
          var otStr = (ohe && (ohe.time || (ohe.slot && ohe.slot.time))) || '';
          var ohh = String(otStr).slice(0, 2);
          if (!/^\d{2}$/.test(ohh)) ohh = String(oi < 10 ? '0' + oi : oi);
          var ot = (typeof os.temp === 'number') ? os.temp : null;
          var or = (typeof os.rain === 'number') ? os.rain : 0;
          var og = (typeof os.wind === 'number') ? os.wind : 0;
          if (or > oRainPeak) { oRainPeak = or; oRainH = ohh + ':00'; }
          if (og > oWindPeak) { oWindPeak = og; oWindH = ohh + ':00'; }
          if (ot !== null) {
            if (oHot === null || ot > oHot) { oHot = ot; oHotH = ohh + ':00'; }
            if (oCold === null || ot < oCold) { oCold = ot; oColdH = ohh + ':00'; }
          }
        }
        if (oRainPeak >= TD_WT_HAZ.rainHeavy && oRainPeak > rainPeak) {
          append('🌧️', tdI18nFmt('designer.env.risk.laterRain',
            'Later today ({t}): heavy rain up to {n}% (after trip)',
            { t: oRainH, n: oRainPeak }), false, _dayTag);
        }
        if (oWindPeak >= TD_WT_HAZ.windHigh && oWindPeak > windPeak) {
          append('💨', tdI18nFmt('designer.env.risk.laterWind',
            'Later today ({t}): gusts to {n} km/h (after trip)',
            { t: oWindH, n: oWindPeak }), false, _dayTag);
        }
        if (oCold !== null && oCold <= _whAdj.coldMed && (cold === null || oCold < cold)) {
          append('🥶', tdI18nFmt('designer.env.risk.laterFreeze',
            'Later today ({t}): freezing low of {n}°C (after trip)',
            { t: oColdH, n: Math.round(oCold) }), false, _dayTag);
        }
        if (oHot !== null && oHot >= _whAdj.heatMed && (hot === null || oHot > hot)) {
          append('🥵', tdI18nFmt('designer.env.risk.laterHeat',
            'Later today ({t}): {kind} up to {n}°C (after trip)',
            { t: oHotH, n: Math.round(oHot), kind: tdI18nText(oHot >= _whAdj.heatSevere ? 'designer.env.risk.heatwaveKind' : 'designer.env.risk.hotKind', oHot >= _whAdj.heatSevere ? 'Heatwave' : 'Hot') }), false, _dayTag);
        }
      }
    }
    // A Quick Trip whose window has no forecast block at all (fetch already
    // past the return, or the day lacks dt-tagged hours): don't fabricate a
    // narrower result — report nothing weather-wise rather than pulling in
    // the whole day's pre-/post-trip extremes. Whole-day trips always answer.
    if (bounds && sawHours && !anyWindow) return [];
    if (!rows.length && !bounds) return [];
    return rows;
  } catch (_) { return null; }
};;

/**
 * Quick Risks for the env inspector card. Weather rows come from the
 * canonical forecast-hazard engine over the env payload (tdEnvWeatherRisks)
 * so the card says exactly what the 5-day forecast says for the trip's own
 * window; non-weather advisories (seasonal/lunar) still come from the
 * shared advisory seams.
 *
 * WITHOUT a weather payload for this trip there are NO weather rows. The
 * advisory seams used to answer on their own in that state, and their
 * out-of-window informational rows ("Hot day — up to 31°C" for each day after
 * the return) landed here as if they were risks to act on — six near-duplicate
 * heat chips with no context whenever the weather fetch failed (user report:
 * "we do not need to show dummy hazards if current weather fails"). Two rules
 * close it: an `outsideTrip` row is informational everywhere else in the app
 * (ActiveTripFullWidget skips exactly these), and a weather-derived row may not
 * be claimed by a card whose own forecast engine could not measure it — the
 * same rule the payload-present branch already applies in the other direction.
 */
globalThis.tdEnvDeriveRisks = function tdEnvDeriveRisks(state, wxRaw) {
  var out = [];
  var seen = {};
  var push = function (a) {
    if (!a) return;
    var sev = a.severity;
    if (sev !== 'high' && sev !== 'med') return;
    // Positive advisories (insights opportunities / tactical shifts) are
    // NOT risks — the Risks card must never flag a benefit (user report:
    // "Golden hour light window" rendered as a MED risk chip). The
    // canonical derive already tags them 'low', but a legacy seam may not,
    // so exclude by kind as well as by severity.
    if (a.isOpportunity === true || a.isTacticalShift === true) return;
    // Outside the trip window = informational, never a risk (the AT panel
    // skips these rows too). Keeping them showed a heat warning for days the
    // user is not out — six of them, one per forecast day.
    if (a.outsideTrip === true) return;
    var t = String(a.title || a.label || '').trim();
    if (!t) return;
    var day = String(a.day || '').trim();
    // Dedupe per DAY, not per title (multi-day trips legitimately carry the
    // same hazard on two different days — a heatwave on day 1 and day 3 are
    // two rows, and collapsing them hid the second one).
    var key = day + '\u0000' + t;
    if (seen[key]) return;
    seen[key] = true;
    out.push({ icon: a.icon || (sev === 'high' ? '🚩' : '⚠️'), label: t, severity: sev, day: day });
  };
  // Trip Weather Envelope (docs/weather-providers.md): hazards derived
  // from the WHOLE route across the trip's days, additive to the selected
  // location's window risks — a freezing night at a far node the origin never
  // saw must still surface. Distinct copy so the two are never confused.
  try {
    if (typeof window !== 'undefined' && window.__tdTripEnvelope
        && Array.isArray(window.__tdTripEnvelope.hazards)) {
      var _envHazLabels = {
        freeze: tdI18nText('designer.env.risk.envFreeze', 'Freezing temperatures on the route'),
        heat: tdI18nText('designer.env.risk.envHeat', 'High heat on the route'),
        wind: tdI18nText('designer.env.risk.envWind', 'High wind on the route'),
        rain: tdI18nText('designer.env.risk.envRain', 'Heavy rain on the route'),
        // The amount half of rain (envelope TD_ENV_HAZ.precipMm): its own row,
        // because a route can fail on volume while its chance stays low.
        precip: tdI18nText('designer.env.risk.envPrecip', 'Heavy rain volume on the route')
      };
      var _envHazIcons = { freeze: '❄️', heat: '🥵', wind: '💨', rain: '🌧️', precip: '💧' };
      for (var _ehi = 0; _ehi < window.__tdTripEnvelope.hazards.length; _ehi++) {
        var _eh = window.__tdTripEnvelope.hazards[_ehi];
        if (!_eh) continue;
        // Never fall back to the raw hazard key: an unmapped key used to print
        // "Trip-wide precip", which is a dictionary name on a card. The label
        // map and this guard are one contract — add the key to BOTH.
        var _ehLabel = _envHazLabels[_eh.key];
        if (!_ehLabel) continue;
        if (_eh.key === 'precip') {
          var _ehMm = _tdMmText(_eh.value);
          if (_ehMm) _ehLabel += ' \u00B7 ' + tdI18nFmt('designer.env.mm', '{mm} mm', { mm: _ehMm });
        }
        push({
          title: _ehLabel,
          icon: _envHazIcons[_eh.key] || '⚠️',
          severity: _eh.level === 'severe' ? 'high' : 'med'
        });
      }
    }
  } catch (_) { /* best-effort */ }
  var canonical = tdEnvWeatherRisks(state, wxRaw);
  var seamRows = [];
  var seamUsed = false;
  var collectSeam = function (adv) {
    if (!Array.isArray(adv)) return;
    for (var i = 0; i < adv.length; i++) seamRows.push(adv[i]);
  };
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveAdvisories === 'function' &&
        typeof window.atReadTripDraft === 'function') {
      collectSeam(window.atDeriveAdvisories(window.atReadTripDraft()));
      seamUsed = true;
    }
  } catch (_) { /* fall through */ }
  if (!seamUsed) {
    try {
      if (typeof window !== 'undefined' && window.InsightsWidgetAdvisories &&
          typeof window.InsightsWidgetAdvisories.derive === 'function') {
        var wData = null;
        if (typeof window.InsightsWidgetAdvisories.fetch === 'function') {
          try { wData = window.InsightsWidgetAdvisories.fetch(state); } catch (_) {}
        }
        var adv2 = window.InsightsWidgetAdvisories.derive(state, wData);
        if (Array.isArray(adv2)) {
          for (var j = 0; j < adv2.length; j++) {
            // Carry the opportunity/tactical-shift kind through so the
            // risk filter below can exclude positive advisories (a mapped
            // row that dropped these flags would surface a golden-hour
            // benefit as a MED risk), and the out-of-window flag for the
            // same reason — dropping it here made every "later today" note
            // read as an in-window risk.
            seamRows.push({
              title: adv2[j].title,
              icon: adv2[j].icon,
              severity: adv2[j].severity || 'med',
              isOpportunity: adv2[j].isOpportunity,
              isTacticalShift: adv2[j].isTacticalShift,
              outsideTrip: adv2[j].outsideTrip
            });
          }
        }
      }
    } catch (_) { /* fall through */ }
  }
  if (canonical === null) {
    // No payload to answer from (no forecast for this location, a fetch that
    // failed, a demo/mock state): the NON-weather advisories still answer
    // (seasonal, lunar), but no weather row may be claimed — the seams' weather
    // rows would be statements this card cannot stand behind, and a failed
    // fetch must not fill the card with invented hazards (user rule).
    for (var p = 0; p < seamRows.length; p++) {
      if (tdEnvIsWeatherAdvisory(seamRows[p])) continue;
      push(seamRows[p]);
    }
    return out;
  }
  // Payload answered: canonical weather rows first, then the NON-weather
  // seam advisories. Weather-derived seam rows are dropped so the card can
  // never contradict the canonical list (a "Breezy 18 km/h" advisory row
  // disappears when the canonical engine found no ≥40 km/h wind).
  for (var c = 0; c < canonical.length; c++) {
    push({
      title: canonical[c].label,
      icon: canonical[c].icon,
      severity: canonical[c].severity,
      // Carry the calendar day through: the canonical engine tags multi-day
      // rows with it, and the risks list renders it as its own chip.
      day: canonical[c].day
    });
  }
  for (var s = 0; s < seamRows.length; s++) {
    if (tdEnvIsWeatherAdvisory(seamRows[s])) continue;
    push(seamRows[s]);
  }
  return out;
};;

globalThis.tdToggleRisksCard = function tdToggleRisksCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-risks-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};;

/**
 * Collapse/expand ONE designer card and keep its header honest.
 *
 * The card's `.collapsed` class is the ONE state owner (the card CSS hides the
 * body off it), so every entry point goes through here instead of writing the
 * class itself. Two things follow the class so the header can never disagree
 * with the card: `aria-expanded` on the head (screen readers). Neither
 * designer card head carries a nested glyph button any more — both close with
 * the shared decorative `.td-sec-chevron`, which CSS rotates off `.collapsed`
 * — so the head is the ONE control and there is no second mark to keep in
 * step.
 *
 * @param {Element} card the card element (`.td-insp-card` / `.td-risk-card`)
 * @param {string} headId selector for the card's interactive head
 * @returns {boolean} the collapsed state after the flip
 */
function _tdToggleCardWithHead(card, headId) {
  if (!card || !card.classList || typeof card.classList.toggle !== 'function') return false;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = (card.querySelector && headId) ? card.querySelector(headId) : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
  return collapsed;
};

globalThis.tdToggleEnvCard = function tdToggleEnvCard(card) {
  return _tdToggleCardWithHead(card, '#td-env-head-toggle');
};;

// Trip Score card (user request: "clicking on the header it should collapse and
// expand the card"). Its body already collapses off the shared
// `.td-risk-card.collapsed .td-risk-card-body` rule — only the interactive head
// and the affordances were missing, so the state owner is the same one Quick
// Risks uses.
globalThis.tdToggleScoreCard = function tdToggleScoreCard(card) {
  return _tdToggleCardWithHead(card, '#td-env-score-toggle');
};;

globalThis.tdToggleSunCard = function tdToggleSunCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-sun-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};;

globalThis.tdToggleLunarCard = function tdToggleLunarCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-lunar-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};;

globalThis.tdInspSetText = function tdInspSetText(inspRoot, bindKey, text) {
  if (!inspRoot || typeof inspRoot.querySelector !== 'function') return;
  var el = inspRoot.querySelector('[data-bind="' + bindKey + '"]');
  if (el) el.textContent = text;
};;

globalThis.tdInspSetFakeForecast = function tdInspSetFakeForecast(inspRoot, state) {
  // Seed deterministic fake forecast from the start date + duration.
  var seed = (state.startDate || '2026-08') + '|' + (state.durationDays || 4);
  var h = tdPseudoHash(seed);
  tdInspSetText(inspRoot, 'insp-fc-high',  (12 + (h % 12)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-low',   (-6 + (h % 14)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-wind',  (5 + (h % 35)) + ' km/h');
  tdInspSetText(inspRoot, 'insp-fc-rain',  (h % 61) + '%');
  tdInspSetText(inspRoot, 'insp-fc-sunrise', tdPseudoTime(h, 0));
  tdInspSetText(inspRoot, 'insp-fc-sunset',  tdPseudoTime(h, 1));
};;

globalThis.tdInspClearForecast = function tdInspClearForecast(inspRoot) {
  var cells = ['high', 'low', 'wind', 'rain', 'sunrise', 'sunset'];
  for (var i = 0; i < cells.length; i++) {
    tdInspSetText(inspRoot, 'insp-fc-' + cells[i], '—');
  }
};;
