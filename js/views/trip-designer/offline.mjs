/* offline.mjs — Offline & freshness card (Trip Designer side panel).
 *
 * The user asked for the trip's cache / offline answer to live in ONE section:
 * "so it is clear that the trip's important info will be available or not
 * offline, or if it is outdated". Before this card the answer was spread over
 * the Conditions card's freshness row, a dismissible banner under the route
 * form, and a plugin capability badge in Preferences — and none of them said
 * whether a reload with no signal would still have the forecast.
 *
 * Every state on this card is MEASURED by js/offline-readiness.mjs (the
 * AppCache store entry for the trip's own forecast location, the real service
 * worker tile coverage, local-first storage counts). Nothing here infers
 * availability from a plugin flag, a capability badge, or `navigator.onLine`
 * alone. The module returns state KEYS + numbers; every string below resolves
 * through the designer's i18n dictionary, so EN + ES stay in one place.
 *
 * The MAP row hosts the relocated #td-cache-readiness notice: the download CTA,
 * its progress labels, and its dismiss latch are unchanged (map.mjs still owns
 * them). This card just decides WHICH truth the row reports.
 */

import {
  readForecast,
  readMapArea,
  estimateArea,
  formatBytes,
  verdict,
  ageParts,
  FORECAST_METHOD,
  FORECAST_DAYS_METHOD
} from '../../offline-readiness.mjs';

/** Resolve a designer i18n key with {var} interpolation. */
function _t(key, fallback, vars) {
  var out = (typeof tdResolveBadgeText === 'function')
    ? tdResolveBadgeText(key, fallback)
    : fallback;
  if (vars) {
    Object.keys(vars).forEach(function (k) {
      out = String(out).split('{' + k + '}').join(String(vars[k]));
    });
  }
  return out;
}

/**
 * The trip this canvas's card describes.
 *
 * The Designer's live store is the default, but it is not the only host: the
 * Active Trip reuses this card and never hydrates `__tripDesignerState` (the
 * Designer view is not mounted there), so every seam below measured an EMPTY
 * trip and the card answered "No trip set" over a started trip (user report
 * 2026-11-13). A host therefore publishes the trip it renders as
 * `canvas.__tdTripState` (the Active Trip does it in atHydrateOfflineCard);
 * the Designer host publishes nothing and keeps reading its own store.
 */
function _canvasTripState(canvasEl) {
  var host = (canvasEl && canvasEl.__tdTripState) || null;
  if (host && typeof host === 'object') return host;
  return (typeof tdGetState === 'function') ? tdGetState() : null;
}

/** Human size for an area estimate — the shared formatter (see the module). */
function _sizeLabel(bytes) {
  return formatBytes(bytes);
}

/** HH:MM in local time, for the "Checked 14:32" stamp. */
function _clock(ts) {
  var d = new Date(ts);
  var hh = String(d.getHours()).padStart(2, '0');
  var mm = String(d.getMinutes()).padStart(2, '0');
  return hh + ':' + mm;
}

/** Age → dictionary string via the module's unit key (never copy in the module). */
function _ageLabel(ageMs) {
  var parts = ageParts(ageMs);
  if (parts.unit === 'now') return _t('designer.offline.age.now', 'just now');
  if (parts.unit === 'min') return _t('designer.offline.age.min', '{n} min ago', { n: parts.n });
  return _t('designer.offline.age.h', '{n}h ago', { n: parts.n });
}

/** True when this session fetched the forecast moments ago (→ "Live"). */
function _recentlyFetched() {
  if (typeof window === 'undefined') return false;
  var at = window.__tdForecastFetchTime;
  if (typeof at !== 'number') return false;
  if (Date.now() - at > 5 * 60 * 1000) return false;
  var cm = window.ConnectionMonitor;
  if (cm && typeof cm.getSnapshot === 'function') {
    try { return cm.getSnapshot().online !== false; } catch (_) { /* fall through */ }
  }
  return true;
}

function _setState(node, stateKey, label) {
  if (!node) return;
  node.setAttribute('data-state', stateKey || 'unknown');
  node.textContent = label;
}

function _setSub(card, bind, text, title) {
  var node = card.querySelector('[data-bind="' + bind + '"]');
  if (node) {
    node.textContent = text;
    if (node.setAttribute) {
      if (title) node.setAttribute('title', title);
      else if (node.removeAttribute) node.removeAttribute('title');
    }
  }
}

/** Does a payload carry real coordinates? */
function _payloadHasCoords(p) {
  return !!p && typeof p === 'object'
    && typeof p.lat === 'number' && typeof p.lon === 'number'
    && isFinite(p.lat) && isFinite(p.lon);
}

/** Build the params object for a trip location, or null when it has no coordinates. */
function _locParams(state, key) {
  if (!state) return null;
  if (key === 'origin') {
    var payload = (typeof tdResolveForecastLocation === 'function')
      ? tdResolveForecastLocation(state) : null;
    if (_payloadHasCoords(payload)) return payload;
    var coords = (typeof tdResolveOriginCoords === 'function')
      ? tdResolveOriginCoords(state) : null;
    if (coords) {
      return { lat: coords.lat, lon: coords.lon, name: state.originName || String(state.origin || '') };
    }
    return null;
  }
  if (key === 'destination') {
    var dPayload = (typeof tdEnvLocPayload === 'function')
      ? tdEnvLocPayload(state, 'destination') : null;
    if (_payloadHasCoords(dPayload)) return dPayload;
    if (typeof state.destinationLat === 'number' && typeof state.destinationLon === 'number') {
      return { lat: state.destinationLat, lon: state.destinationLon,
        name: state.destinationName || state.destination || 'Destination' };
    }
    return null;
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var ePayload = (typeof tdEnvLocPayload === 'function')
      ? tdEnvLocPayload(state, key) : null;
    if (_payloadHasCoords(ePayload)) return ePayload;
    var latKey = 'destination-' + (idx + 1) + 'Lat';
    var lonKey = 'destination-' + (idx + 1) + 'Lon';
    var nameKey = 'destination-' + (idx + 1) + 'Name';
    if (typeof state[latKey] === 'number' && typeof state[lonKey] === 'number') {
      return { lat: state[latKey], lon: state[lonKey],
        name: state[nameKey] || (state.destinations && state.destinations[idx]) || ('Destination ' + (idx + 1)) };
    }
  }
  return null;
}

/**
 * Every location this trip needs weather for, in trip order, deduped by
 * coordinates (the origin and the first destination are often the same place).
 * The forecast row and the one-press cache both read THIS list, so "3 forecasts
 * cached" and "cache everything" can never disagree about how many there are.
 */
function _tripLocations(state) {
  var locations = [];
  var seen = {};
  function push(p) {
    if (!p || !_payloadHasCoords(p)) return;
    var key = Number(p.lat).toFixed(3) + ',' + Number(p.lon).toFixed(3);
    if (seen[key]) return;
    seen[key] = true;
    locations.push(p);
  }
  if (!state) return locations;
  if (state.origin) push(_locParams(state, 'origin'));
  if (state.destination) push(_locParams(state, 'destination'));
  if (state.destinations && state.destinations.length) {
    for (var i = 0; i < state.destinations.length; i++) {
      push(_locParams(state, 'destination-' + (i + 1)));
    }
  }
  // A trip built from a ROUTE names its ends but may hold no coordinate fields
  // of its own — the points live on the route (inline or saved). The card
  // measured "no location" and cached no forecasts for a route the map was
  // already drawing (user report 2026-11). Read the SAME chain resolver the
  // area uses; only when the named fields produced nothing, so a normal trip's
  // target count cannot change.
  if (!locations.length) {
    try {
      var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (RU && typeof RU.resolveActiveRoute === 'function') {
        var active = RU.resolveActiveRoute(state, { coordsOnly: true });
        var wps = (active && Array.isArray(active.waypoints)) ? active.waypoints : [];
        for (var w = 0; w < wps.length; w++) {
          var wp = wps[w];
          if (!wp) continue;
          push({ lat: wp.lat, lon: wp.lon, name: String(wp.name || '').trim() });
        }
      }
    } catch (_) { /* no route resolver — the named fields are all we know */ }
  }
  return locations;
}

/**
 * Do two payloads describe the SAME stored forecast?
 *
 * Same ~½ km cell (3 decimals) is the same device copy; a farther pair also
 * counts as one when the trip envelope's own haversine says they are within
 * 50 km, because the envelope clusters weather at that distance. One rule,
 * shared by the target collector and the cache-all run, so the card and the
 * fetch can never disagree about how many entries a trip needs.
 */
function _haversineKm(aLat, aLon, bLat, bLon) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
      return window.RouteUiHelpers.haversineKm(aLat, aLon, bLat, bLon);
    }
  } catch (_) {}
  if (typeof tdTripEnvelopeHaversineKm === 'function') {
    try { return tdTripEnvelopeHaversineKm(aLat, aLon, bLat, bLon); } catch (_) {}
  }
  var toRad = function (d) { return d * Math.PI / 180; };
  var R = 6371;
  var dLat = toRad(bLat - aLat);
  var dLon = toRad(bLon - aLon);
  var s1 = Math.sin(dLat / 2), s2 = Math.sin(dLon / 2);
  var aa = s1 * s1 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * s2 * s2;
  return R * 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa));
}

function _sameCell(a, b) {
  if (!a || !b) return false;
  var al = (typeof a.lat === 'number') ? a.lat : NaN;
  var ao = (typeof a.lon === 'number') ? a.lon : NaN;
  var bl = (typeof b.lat === 'number') ? b.lat : NaN;
  var bo = (typeof b.lon === 'number') ? b.lon : NaN;
  if (!isFinite(al) || !isFinite(ao) || !isFinite(bl) || !isFinite(bo)) return false;
  if (al.toFixed(3) === bl.toFixed(3) && ao.toFixed(3) === bo.toFixed(3)) return true;
  try { return _haversineKm(al, ao, bl, bo) <= 50; } catch (_) {}
  return false;
}

/**
 * Every place the trip needs a forecast for: named points first, then the
 * route envelope's clusters, then the resolved forecast location — deduped by
 * `_sameCell`. The forecast row, the summary other surfaces read, and the
 * one-press cache all resolve their targets HERE, so "2/3 cached" and "cache
 * everything" can never describe different sets.
 *
 * MODULE scope on purpose. This used to live inside `tdCacheEverything` while
 * the forecast summary and the card's render called it from here: every render
 * threw ReferenceError, the mount/refresh callers swallow that, and the card
 * stayed on its "—" placeholder with `data-level="unknown"` (user report:
 * "the offline feature is not working").
 */
function _collectForecastTargets(st) {
  var out = [];
  var seen = [];
  function add(p) {
    if (!p || !_payloadHasCoords(p)) return;
    for (var i = 0; i < seen.length; i++) { if (_sameCell(seen[i], p)) return; }
    seen.push(p);
    out.push(p);
  }
  var base = _tripLocations(st) || [];
  for (var i = 0; i < base.length; i++) add(base[i]);
  try {
    if (typeof tdTripEnvelopeSamples === 'function' && typeof tdTripEnvelopeClusters === 'function') {
      var samples = tdTripEnvelopeSamples(st) || [];
      var clusters = samples.length ? (tdTripEnvelopeClusters(samples) || []) : [];
      for (var c = 0; c < clusters.length; c++) {
        var cl = clusters[c];
        if (cl && typeof cl.lat === 'number' && typeof cl.lon === 'number') add({ lat: cl.lat, lon: cl.lon });
      }
    }
  } catch (_) {}
  try {
    if (typeof tdResolveForecastLocation === 'function') add(tdResolveForecastLocation(st));
  } catch (_) {}
  return out;
}

/**
 * The device copy of a place's forecast, whichever method wrote it.
 *
 * The designer fetches `getWeatherForecast` (the one call carrying both
 * `current` and `days`) and mirrors it into `getCurrentWeather`; other surfaces
 * write that sibling directly. Measuring only ONE of the two made this card
 * report "Not saved yet — needs a connection" over a forecast the Conditions
 * card was displaying (user report 2026-11-10: "it shows [not saved] but I do
 * have forecast"). Newest entry wins — the same rule for every reader.
 */
function _readTripForecast(params) {
  var days = readForecast(params, { method: FORECAST_DAYS_METHOD });
  var current = readForecast(params, { method: FORECAST_METHOD });
  if (days.state === 'none') return current;
  if (current.state === 'none') return days;
  return (Number(days.ts) || 0) >= (Number(current.ts) || 0) ? days : current;
}

/** Aggregate forecast readiness across all whole-trip forecast targets. */
function _forecastTargetsSummary(state) {
  var targets = _collectForecastTargets(state) || [];
  var out = { total: targets.length, saved: 0, outdated: 0, none: 0, state: 'none', tipParams: null };
  if (!targets.length) { out.state = 'none'; return out; }
  // A cached forecast within the same reuse radius (<=50 km, _sameCell) covers
  // nearby trip places — reuse it so two locations 5 km apart don't report a
  // missing forecast when one is already cached.
  var reads = [];
  for (var ri = 0; ri < targets.length; ri++) reads.push(_readTripForecast(targets[ri]));
  function _coveredByNearby(i) {
    var t = targets[i];
    if (!t) return null;
    for (var j = 0; j < targets.length; j++) {
      if (j === i) continue;
      var rj = reads[j];
      if (!rj || rj.state === 'none') continue;
      try { if (_sameCell(t, targets[j])) return rj; } catch (_) {}
    }
    // Also accept the currently resolved/selected forecast payload if it covers
    // this target (same weather cell) — e.g. Conditions card already has live data.
    try {
      var resolved = (typeof tdResolveForecastLocation === 'function') ? tdResolveForecastLocation(state) : null;
      if (resolved && _sameCell(t, resolved)) {
        var rr = _readTripForecast(resolved);
        if (rr && rr.state !== 'none') return rr;
      }
    } catch (_) {}
    return null;
  }
  var anyOutdated = false;
  var anyMissing = false;
  for (var i = 0; i < targets.length; i++) {
    var r = reads[i];
    var st = r && r.state ? r.state : 'none';
    if (st === 'none') {
      var alt = _coveredByNearby(i);
      if (alt) { r = alt; st = r.state || 'saved'; }
    }
    if (st === 'saved') out.saved++;
    else if (st === 'outdated') { out.outdated++; out.saved++; anyOutdated = true; }
    else { out.none++; anyMissing = true; }
  }
  if (anyMissing) out.state = 'none';
  else if (anyOutdated) out.state = 'outdated';
  else out.state = 'saved';
  // Tooltip: prefer selected/resolved location, else first target.
  try {
    var tip = (typeof tdResolveForecastLocation === 'function') ? tdResolveForecastLocation(state) : null;
    if (!_payloadHasCoords(tip) && targets.length) tip = targets[0];
    out.tipParams = tip || targets[0] || null;
  } catch (_) { out.tipParams = targets[0] || null; }
  return out;
}

/** Count how many of the trip's whole-trip forecast targets are cached on this device. */
function _countCachedForecasts(state) {
  var sum = _forecastTargetsSummary(state);
  return sum.saved || 0;
}

/**
 * The map row's sub line: the area's size AND the zoom window the download will
 * store.
 *
 * The size alone could not answer "did the trip get bigger?" (see
 * estimateArea's note: one warm is capped, so a 5 km walk and a 160 km
 * multi-destination trip both price ~11 MB). The window is the fact that moves
 * with the chain, and it states what the offline map will actually contain.
 */
function _mapSubText(est) {
  if (!est) return '';
  var size = _sizeLabel(est.bytes);
  if (!size) return '';
  var hasWin = typeof est.minZoom === 'number' && typeof est.maxZoom === 'number';
  if (!hasWin) return _t('designer.offline.map.sub', '{est}', { est: size });
  return _t('designer.offline.map.subZoom', '{est} · zoom {min}–{max}',
    { est: size, min: est.minZoom, max: est.maxZoom });
}

/**
 * Tooltip for the map row: how far the trip's area reaches, so "the trip got
 * twice as long" is visible in the user's own units, not only in zoom levels.
 * Plain haversine over the box's two corners — the same math the shared
 * RouteUiHelpers exposes, used through that seam when it is loaded.
 */
function _mapSubTitle(est, bbox) {
  if (!est || !bbox || bbox.length < 4) return '';
  var size = _sizeLabel(est.bytes);
  if (!size) return '';
  var km = null;
  try {
    var fn = (typeof window !== 'undefined' && window.RouteUiHelpers
      && typeof window.RouteUiHelpers.haversineKm === 'function')
      ? window.RouteUiHelpers.haversineKm : null;
    if (fn) {
      var s = Number(bbox[0]), w = Number(bbox[1]), n = Number(bbox[2]), e = Number(bbox[3]);
      if (isFinite(s) && isFinite(w) && isFinite(n) && isFinite(e)) {
        km = fn(s, w, n, e);
      }
    }
  } catch (_) { km = null; }
  if (typeof km !== 'number' || !isFinite(km) || km <= 0) return '';
  return _t('designer.offline.map.spanTitle', 'Area {km} km across · stored at zoom {min}–{max}',
    { km: Math.round(km), min: est.minZoom, max: est.maxZoom });
}

/**
 * Tooltip for the forecast row — WHICH weather this cache holds (user request:
 * "add a tooltip so I know what weather we are storing the cache for").
 *
 * Names the location the trip's Conditions card is reading (the SAME resolver
 * the fetch used, so the tooltip describes the entry the row just measured) and
 * the trip window when the trip states one (the shared `tdTripEndDate` rule,
 * never a private start+duration copy). A place that cannot be named answers ''
 * rather than claiming one.
 */
function _forecastSubTitle(state, params) {
  var place = '';
  if (typeof params === 'string') place = params.trim();
  else if (params && typeof params === 'object') place = String(params.name || '').trim();
  if (!place) return '';
  var window = '';
  if (state && state.startDate
      && typeof state.durationDays === 'number' && state.durationDays > 0
      && typeof tdTripEndDate === 'function' && typeof tdFormatDate === 'function') {
    try {
      var start = new Date(state.startDate);
      var end = tdTripEndDate(state);
      if (!isNaN(start.getTime()) && end && !isNaN(end.getTime())) {
        var day = function (d) {
          var s = String(tdFormatDate(d)); // 'Sep 4, 06:11'
          var i = s.indexOf(', ');
          return i === -1 ? s : s.slice(0, i);
        };
        var a = day(start);
        var b = day(end);
        if (a) window = (a === b) ? a : a + ' – ' + b;
      }
    } catch (_) { window = ''; }
  }
  if (!window) {
    return _t('designer.offline.forecast.tip', 'Forecast stored for {place}', { place: place });
  }
  return _t('designer.offline.forecast.tipWindow', 'Forecast stored for {place} · {window}',
    { place: place, window: window });
}

/** The applied route's own record from the saved-route library, or null.
 *  Read through the versioned storage helper first (the flat key is its own
 *  compatibility contract), the same two-step read the offline module uses for
 *  local-first counts. */
function _appliedRouteRecord(state) {
  var id = state && state.routeId;
  if (id === null || id === undefined || id === '') return null;
  var list = null;
  try {
    var w = (typeof window !== 'undefined') ? window : null;
    if (w && w.TripDialedStorage && typeof w.TripDialedStorage.get === 'function') {
      var v = w.TripDialedStorage.get('td_saved_routes');
      if (Array.isArray(v)) list = v;
    }
    if (!list && w && w.localStorage) {
      var raw = w.localStorage.getItem('td_saved_routes');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      }
    }
  } catch (_) { list = null; }
  if (!list) return null;
  for (var i = 0; i < list.length; i++) {
    if (list[i] && String(list[i].id) === String(id)) return list[i];
  }
  return null;
}

/** Set (or clear) the tooltip on a row, so the whole row is hoverable. */
function _setRowTip(card, rowKey, tip) {
  if (!card || typeof card.querySelector !== 'function') return;
  var row = card.querySelector('[data-off-row="' + rowKey + '"]');
  if (!row || typeof row.setAttribute !== 'function') return;
  if (tip) row.setAttribute('title', tip);
  else if (row.removeAttribute) row.removeAttribute('title');
}

/** Translated row name for the verdict sentence. */
function _rowName(key) {
  if (key === 'forecast' || key === 'forecastStale') {
    return _t('designer.offline.row.forecast', 'Weather forecast');
  }
  return _t('designer.offline.row.map', 'Map area');
}

function _missingLabel(list) {
  return (list || []).map(function (key) {
    if (key === 'forecastStale') return _rowName(key) + ' · ' + _t('designer.offline.state.outdated', 'Outdated');
    if (key === 'mapPartial') return _rowName(key) + ' · ' + _t('designer.offline.state.partial', 'Partial');
    return _rowName(key);
  }).join(', ');
}

/**
 * The trip's NAMED places (home, destination, extra stops) in trip order,
 * deduped by the same ~½ km cell the store uses.
 *
 * Separate from `_tripLocations`: that list feeds the cache TARGETS, which are
 * deliberately collapsed within the 50 km reuse radius (one fetch covers the
 * group). This list is what the user thinks of as "the places of this trip" and
 * must stay one-per-place, or the row could never say that a place is being
 * covered by a neighbour's copy.
 */
function _namedTripPlaces(state) {
  var out = [];
  var seen = {};
  function add(key) {
    var p = _locParams(state, key);
    if (!_payloadHasCoords(p)) return;
    var cell = Number(p.lat).toFixed(3) + ',' + Number(p.lon).toFixed(3);
    if (seen[cell]) return;
    seen[cell] = true;
    var name = '';
    try {
      if (typeof tdEnvSelectedLocLabel === 'function') name = String(tdEnvSelectedLocLabel(state, key) || '');
    } catch (_) { name = ''; }
    if (!name) name = String(p.name || '').trim();
    if (!name) name = (key === 'origin')
      ? _t('designer.offline.places.home', 'Home')
      : _t('designer.offline.places.destination', 'Destination');
    out.push({ key: key, params: p, name: name });
  }
  if (!state) return out;
  if (state.origin) add('origin');
  if (state.destination) add('destination');
  if (state.destinations && state.destinations.length) {
    for (var i = 0; i < state.destinations.length; i++) add('destination-' + (i + 1));
  }
  return out;
}

/**
 * One sentence about the trip's PLACES, not the cache entries.
 *
 * The forecast row counted TARGETS, and targets collapse within the 50 km reuse
 * radius — so a two-place trip whose destination was covered by the home copy
 * read "1/1 forecasts cached", which answers "did the trip get its weather?"
 * but never tells the user WHICH place is relying on a reused copy (user
 * request 2026-11-17: "tell me if we have the forecast for the 2 locations or
 * if we are reusing but mention this to the user"). This states it plainly:
 * both saved, one reused (and from where), or which place has none.
 *
 * Empty for a trip with fewer than two distinct places — there is nothing to
 * compare, and the row's own count still explains that case.
 */
function _placesNote(state) {
  var places = _namedTripPlaces(state);
  if (places.length < 2) return '';
  var items = [];
  for (var i = 0; i < places.length; i++) {
    var own = _readTripForecast(places[i].params);
    var has = !!(own && own.state !== 'none');
    var source = '';
    if (!has) {
      for (var j = 0; j < places.length; j++) {
        if (j === i) continue;
        var rj = _readTripForecast(places[j].params);
        if (rj && rj.state !== 'none' && _sameCell(places[i].params, places[j].params)) {
          source = places[j].name;
          break;
        }
      }
    }
    items.push({ name: places[i].name, own: has, source: source });
  }
  var missing = [];
  var reused = [];
  for (var k = 0; k < items.length; k++) {
    if (items[k].own) continue;
    if (items[k].source) reused.push(items[k]);
    else missing.push(items[k]);
  }
  var and = _t('designer.offline.places.and', '&');
  function joinNames(list) {
    var names = list.map(function (it) { return it.name; });
    if (names.length <= 1) return names[0] || '';
    if (names.length === 2) return names[0] + ' ' + and + ' ' + names[1];
    return names.slice(0, -1).join(', ') + ' ' + and + ' ' + names[names.length - 1];
  }
  if (missing.length) {
    return _t('designer.offline.places.missing', 'No forecast for {places}',
      { places: joinNames(missing) });
  }
  if (reused.length === 1) {
    return _t('designer.offline.places.reuse', '{place} reuses {source}’s forecast (same weather area)',
      { place: reused[0].name, source: reused[0].source });
  }
  if (reused.length > 1) {
    return _t('designer.offline.places.reuseMany', '{n} places reuse a nearby forecast',
      { n: reused.length });
  }
  return places.length === 2
    ? _t('designer.offline.places.savedBoth', 'Forecast saved for both places')
    : _t('designer.offline.places.savedAll', 'Forecast saved for all {n} places', { n: places.length });
}

/**
 * Render the whole card. `state` is the designer draft state (the same object
 * tdResolveForecastLocation reads), so the forecast row describes the location
 * the trip's Conditions card is showing — not the home base.
 */
globalThis.tdRenderOfflineReadiness = function tdRenderOfflineReadiness(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var card = canvasEl.querySelector('#td-canvas-offline');
  if (!card) return;
  // Gate: offline support disabled — hide the entire offline readiness card.
  if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  // The disclosure belongs to the CARD, so it is wired by the card's own
  // render — not only by the designer's mount. The Active Trip mounts this
  // same card without running that mount, which left the header with no
  // listener at all: clicking it did nothing (user report 2026-11-17: "I
  // cannot expand this manually"). Idempotent, so a repaint cannot stack.
  _wireOfflineCardHead(canvasEl);
  state = state || _canvasTripState(canvasEl);

  // ONE press for the whole card (user request 2026-11). Wired once per pill:
  // the button is inside the markup this card owns, and a re-render must not
  // stack listeners on it.
  var cacheAllBtn = card.querySelector('#td-off-cache-all');
  if (cacheAllBtn && !cacheAllBtn.__tdWired) {
    cacheAllBtn.__tdWired = true;
    cacheAllBtn.addEventListener('click', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      // forceRefresh, like the save CTA's pass (wiring.mjs): "Cache
      // everything" is a user asking for a cache NOW, so a TTL-valid entry
      // is not an answer. One cache behaviour, two entry points.
      if (typeof globalThis.tdCacheEverything === 'function') globalThis.tdCacheEverything(canvasEl, { forceRefresh: true });
    });
  }

  var mapOn = (typeof tdIsPluginEnabled === 'function') ? !!tdIsPluginEnabled('map') : true;

  // ── Forecast row ────────────────────────────────────────────────────
  // Measure ALL whole-trip forecast targets (named points + envelope clusters),
  // so readiness matches what cache-all stores and what the trip envelope uses.
  var fcSum = _forecastTargetsSummary(state);
  // Per-PLACE coverage (own copy vs reused from a neighbour), computed from the
  // same store reads; the row states it so "1/1 cached" can never hide that
  // one of the two places only has the other's weather.
  var placeNote = _placesNote(state);
  var fc = { state: fcSum.state, ageMs: 0, ts: null };
  var fcChip, fcSub;
  if (fcSum.total === 0) {
    fc = { state: 'none', ageMs: 0, ts: null };
    fcChip = { state: 'none', label: _t('designer.offline.state.none', 'Needs signal') };
    fcSub = _t('designer.offline.forecast.none', 'Not saved yet — needs a connection');
  } else if (fcSum.state === 'none') {
    fcChip = { state: 'none', label: _t('designer.offline.state.none', 'Needs signal') };
    fcSub = (fcSum.saved > 0)
      ? (placeNote
          ? placeNote + ' — ' + _t('designer.offline.forecast.cacheHint', 'cache everything for full offline coverage')
          : _t('designer.offline.forecast.partialCount', '{saved}/{total} forecasts cached — cache everything for full offline coverage', { saved: fcSum.saved, total: fcSum.total }))
      : _t('designer.offline.forecast.none', 'Not saved yet — needs a connection');
  } else {
    // Use newest age among saved targets for display.
    var newestAge = null;
    try {
      var targetsForAge = _collectForecastTargets(state) || [];
      for (var tai = 0; tai < targetsForAge.length; tai++) {
        var tr = _readTripForecast(targetsForAge[tai]);
        if (tr && tr.state !== 'none' && typeof tr.ageMs === 'number') {
          newestAge = (newestAge === null) ? tr.ageMs : Math.min(newestAge, tr.ageMs);
        }
      }
    } catch (_) {}
    fc.ageMs = newestAge == null ? 0 : newestAge;
    var when = _ageLabel(fc.ageMs);
    var outdated = fcSum.state === 'outdated';
    fcChip = {
      state: fcSum.state,
      label: outdated
        ? _t('designer.offline.state.outdated', 'Outdated')
        : _t('designer.offline.state.saved', 'Saved')
    };
    var lead = outdated
      ? _t('designer.offline.forecast.outdated', 'Last saved forecast — outdated')
      : (_recentlyFetched()
          ? _t('designer.offline.forecast.live', 'Live')
          : _t('designer.offline.forecast.saved', 'On this device'));
    fcSub = placeNote
      ? placeNote + ' · ' + lead + ' · ' + when
      : (fcSum.total > 1
          ? _t('designer.offline.forecast.countTotal', '{saved}/{total} forecasts cached', { saved: fcSum.saved, total: fcSum.total }) + ' · ' + lead + ' · ' + when
          : lead + ' · ' + when);
  }
  _setState(card.querySelector('[data-bind="td-off-forecast-state"]'), fcChip.state, fcChip.label);
  _setSub(card, 'td-off-forecast-sub', fcSub);
  // The places clause rides the row's tooltip too: the row states which weather
  // is stored, and "reused from X" is part of that answer.
  var fcTip = _forecastSubTitle(state, fcSum.tipParams);
  if (placeNote) fcTip = fcTip ? fcTip + ' · ' + placeNote : placeNote;
  _setRowTip(card, 'forecast', fcTip);

  // ── Map row ─────────────────────────────────────────────────────────
  // A reading already taken for THIS area is reused, so a re-render (a state
  // change, a weather event, a keystroke) repaints the measured answer instead
  // of flashing "Checking…" — the old code always re-entered 'checking' and
  // only left it when a probe settled, so a second render during a probe could
  // park the row there for good (user report: "sometimes it gets stuck").
  var mapChip, mapSub, mapSubTitle = '';
  var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
  var bboxKey = bbox ? _bboxKey(bbox) : '';
  // A "no location" error belongs to the state the card was in when the job
  // ran, not to the trip (user report 2026-11: the card said "Add a location to
  // size the area" over a trip whose Where section names ciudad real). It is a
  // state the map row already states, so once an area exists the job line is
  // cleared instead of aging on screen.
  try {
    var staleJob = canvasEl._tdOfflineCacheJob;
    if (bbox && staleJob && staleJob.status === 'error'
        && (staleJob.code === 'no-location'
            || staleJob.message === _t('designer.offline.map.none', 'Add a location to size the area'))) {
      _setJobStatus(canvasEl, 'idle', '');
    }
  } catch (_) { /* the job line is progress chrome — never block the card */ }
  // A reading is reused for the SAME area — EXCEPT an 'unknown' one. 'unknown'
  // is the mark of a check that could not be made (the map seam not loaded
  // yet, a read that threw, a probe that timed out), not a measurement, and
  // reusing it parked the row on "Unknown" for the whole area with no download
  // path (user report: "it says that unknown but the route is just not
  // cached"). An unmeasurable outcome therefore never counts as an answer: the
  // next render re-tries.
  var known = (_lastMapState && _lastMapState !== 'unknown' && bboxKey && bboxKey === _lastBboxKey)
    ? _lastMapState : null;
  if (!mapOn) {
    mapChip = { state: 'off', label: _t('designer.offline.state.off', 'Unavailable') };
    mapSub = _t('designer.offline.map.off', 'Map plugin is off');
  } else if (!bbox) {
    mapChip = { state: 'empty', label: _t('designer.offline.state.empty', 'No location') };
    mapSub = _t('designer.offline.map.none', 'Add a location to size the area');
  } else {
    mapChip = known
      ? { state: known, label: _stateLabel(known) }
      : { state: 'checking', label: _t('designer.offline.state.checking', 'Checking…') };
    // The price carries the window it was measured with (estimateArea), so a
    // multi-destination trip's row states the zoom the download will store.
    var mapEst = estimateArea(bbox);
    mapSub = _mapSubText(mapEst);
    mapSubTitle = _mapSubTitle(mapEst, bbox);
  }
  _setState(card.querySelector('[data-bind="td-off-map-state"]'), mapChip.state, mapChip.label);
  _setSub(card, 'td-off-map-sub', mapSub, mapSubTitle);
  // Plugin off → the ROW goes (user request). "Unavailable · Map plugin is
  // off" spent a line of an offline-readiness card on a feature the user has
  // switched off, and nothing about it can be cached, probed or downloaded.
  // The row comes back the moment the plugin is re-enabled, because this is
  // read on every render.
  var mapRow = card.querySelector('[data-off-row="map"]');
  if (mapRow) mapRow.hidden = !mapOn;

  // ── Verdict ─────────────────────────────────────────────────────────
  // Computed from the FORECAST row we already resolved plus the map row's
  // state; the map state arrives async, so the verdict starts from the
  // last-known coverage and is re-rendered when the probe settles.
  var mapState = known || (bbox && mapOn ? 'checking' : (!bbox ? 'empty' : (mapOn ? 'none' : 'off')));
  // ONE staleness read, taken BEFORE the badge is painted and handed to both
  // paint paths (here and the probe settle in _paintMapState). Painting it as
  // a patch afterwards is what let the probe settle contradict it.
  var staleCache = false;
  try { staleCache = _offlinePaintStale(canvasEl, state); } catch (_) { staleCache = false; }
  // "Trip changed since last cache" only applies when there is something to
  // cache for this trip (forecast targets or a map area). A cleared/empty trip
  // must not show or keep a stale-cache warning — the card derives from current
  // trip + measured cache state only.
  var hasCacheableTrip = (fcSum.total > 0) || !!bbox;
  if (!hasCacheableTrip) staleCache = false;
  // Recorded on the canvas so the probe THIS render starts can repaint with
  // the same answer — the probe carries no trip state of its own.
  try { canvasEl._tdOfflineStale = staleCache; } catch (_) {}
  _paintVerdict(card, fc, mapState, staleCache);

  // Explicit freshness: trip inputs changed since the last successful cache-all
  // for this trip context. The per-row measurements still reflect current keys,
  // but a prior cache may not cover the new route/forecast targets. The job
  // object carries a stable code ('stale') instead of being identified by its
  // copy: clearing by message text stopped matching across a locale switch and
  // left this warning standing over a trip that had just been cached again.
  try {
    var job = canvasEl._tdOfflineCacheJob;
    if (staleCache) {
      if (!job || (job.status !== 'running' && job.status !== 'error')) {
        _setJobStatus(canvasEl, 'warning', _t('designer.offline.cacheStaleShort', 'Trip changed since last cache — cache again for offline use.'), 'stale');
      }
    } else if (job && job.code === 'stale') {
      _setJobStatus(canvasEl, 'idle', '');
    }
  } catch (_) {}

  // The checked stamp is written when a full pass completes (see _paintVerdict
  // callers) — always with real numbers, never a fake "just now".

  // One coverage read per render: the notice painter reuses this result.
  var hasCoverageSeam = typeof window !== 'undefined' && window.mapLeaflet
    && typeof window.mapLeaflet.checkCacheCoverage === 'function';
  if (hasCoverageSeam) { _seamRetries = 0; _seamAbsent = false; }
  if (bbox && mapOn && hasCoverageSeam) {
    _probeMapArea(canvasEl, card, bbox, bboxKey, fc);
  } else {
    // Nothing to probe: the plugin is off or there is no area (nothing to say
    // about either), or the coverage SEAM is missing.
    //
    // A missing seam is not a measurement: the shell's map modules resolve
    // asynchronously, so the card can render a moment before they exist. That
    // moment used to be reported — and REMEMBERED — as "Unknown", which left
    // the row with no reading and no download path for the whole area. Wait for
    // the seam with a bounded number of retries; only once they run out is
    // "Unknown" the honest verdict (a build with no offline map module).
    if (bbox && mapOn) {
      if (_seamAbsent || _seamRetries >= SEAM_RETRY_MAX) {
        _seamAbsent = true;
        _paintMapState(canvasEl, card, fc, 'unknown', bboxKey, null);
      } else {
        _seamRetries++;
        _scheduleSeamRetry(canvasEl, state);
      }
    }
    if (typeof tdRefreshCacheReadiness === 'function') {
      try { tdRefreshCacheReadiness(canvasEl, null); } catch (_) { /* best-effort */ }
    }
  }
  try { _renderJobStatus(canvasEl); } catch (_) {}
};

/**
 * True when "Create trip" should auto-cache offline data first (forecast/map
 * not fully ready) so the new trip is usable offline. Used for labeling and
 * pre-create caching in the Trip Designer.
 */
globalThis.tdCreateNeedsCaching = function tdCreateNeedsCaching(state, canvasEl) {
  try {
    if (typeof window === 'undefined') return false;
    if (typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) return false;
    if (typeof globalThis.tdOfflineCacheSummary !== 'function') return false;
    var st = state || (typeof tdGetState === 'function' ? tdGetState() : null);
    var sum = globalThis.tdOfflineCacheSummary(st, canvasEl) || {};
    var fcNeeded = !!(sum.forecast && sum.forecast !== 'off' && sum.forecast !== 'saved');
    var mapNeeded = !!(sum.map && sum.map !== 'off' && sum.map !== 'ready' && sum.map !== 'empty');
    var stale = false;
    try { stale = !!(canvasEl && _offlineCacheStale(canvasEl, st)); } catch (_) {}
    if (stale) {
      var hasCacheableTrip = false;
      try {
        var targets = (typeof _collectForecastTargets === 'function') ? _collectForecastTargets(st) : [];
        var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
        hasCacheableTrip = !!((targets && targets.length) || bbox);
      } catch (_) { hasCacheableTrip = !!(sum.bbox); }
      if (!hasCacheableTrip) stale = false;
    }
    return fcNeeded || mapNeeded || stale;
  } catch (_) { return false; }
};

/**
 * The ONE measured cache summary any other surface reads (the ✨ Triggers pop
 * today):
 *   { support, forecast, map, bbox }
 * `forecast` is the store state for the trip's OWN forecast location ('saved' |
 * 'outdated' | 'none' | 'off' when the weather plugin is disabled) and `map` is
 * the REMEMBERED coverage reading for the trip's area ('ready' | 'partial' |
 * 'missing' | 'unknown' | 'empty' | 'off').
 *
 * Deliberately synchronous and probe-free: the card takes the area reading (on
 * every state change), so this only reports the latest MEASURED answer — no
 * second surface probes the same tiles at the same time, and nothing is
 * inferred from a plugin flag. A caller that finds `map: 'unknown'` for an area
 * that HAS bounds asks tdProbeOfflineMapArea for one reading instead of
 * guessing.
 */
globalThis.tdOfflineCacheSummary = function tdOfflineCacheSummary(state, canvasEl) {
  var out = { support: false, forecast: 'off', map: 'off', bbox: false };
  var w = (typeof window !== 'undefined') ? window : null;
  if (w && typeof w.isOfflineSupportAllowed === 'function' && !w.isOfflineSupportAllowed()) {
    return out;
  }
  out.support = true;
  if (!state) state = _canvasTripState(canvasEl);
  var fcOn = (typeof tdIsPluginEnabled === 'function') ? !!tdIsPluginEnabled('weather') : true;
  if (fcOn && state) {
    // Whole-trip forecast readiness (all targets cached for this trip).
    try {
      var fcs = _forecastTargetsSummary(state);
      out.forecast = (fcs && fcs.total > 0) ? (fcs.state || 'none') : 'none';
    } catch (_) {
      out.forecast = 'none';
    }
  }
  var mapOn = (typeof tdIsPluginEnabled === 'function') ? !!tdIsPluginEnabled('map') : true;
  if (!mapOn) return out;
  var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
  if (!bbox) { out.map = 'empty'; return out; }
  out.bbox = true;
  var bboxKey = _bboxKey(bbox);
  // The SAME reuse rule the card applies: a reading belongs to ONE area, and an
  // unmeasurable outcome is never an answer.
  out.map = (_lastMapState && _lastMapState !== 'unknown' && bboxKey && bboxKey === _lastBboxKey)
    ? _lastMapState : 'unknown';
  return out;
};

/**
 * Take ONE coverage reading for the trip's area and record it on the snapshot
 * the card reuses — so a surface asking for a reading also refreshes the card's
 * next render instead of forking a second measurement.
 *
 * @returns {Promise<boolean>} true when a reading was TAKEN (a missing seam or
 *   an unmeasurable result answers false, so a caller can neither mistake "no
 *   answer" for "not cached" nor re-ask in a loop).
 */
/**
 * Cache EVERYTHING the trip needs, in one press.
 *
 * The card's two rows each owned half of "will this work offline?": the map
 * had its own Download control and the forecast was whatever the app happened
 * to have fetched for the base location. A trip that moves needs weather for
 * EVERY stop, so this asks the canonical cachedRpc seam for each one with
 * `forceRefresh` (it writes AppCache per params object, which is the same key
 * `readForecast` reads) and resolves when they have all settled. A location
 * that fails does not abort the rest — the summary after the run reports what
 * is actually stored, not what was attempted.
 *
 * The map download is NOT reimplemented here: the tile cache owns that flow
 * (its Download control knows the bbox, the zoom window and the progress
 * reporting), so this presses that control when it is available.
 *
 * Options (for pre-create auto-cache):
 * - onProgress(info): called with { phase, done, total } for UI progress.
 * - silentToast: true to skip the completion toast (caller owns messaging).
 * - manageButton: false to avoid mutating the card's "Cache everything" button
 *   (caller drives its own busy/progress UI, e.g. the Create Trip bar).
 */

function _setJobStatus(canvasEl, status, message, code) {
  if (!canvasEl) return;
  try {
    canvasEl._tdOfflineCacheJob = {
      status: status || 'idle',
      message: message || '',
      code: code || '',
      at: Date.now()
    };
  } catch (_) {}
  try {
    var card = canvasEl.querySelector ? canvasEl.querySelector('#td-canvas-offline') : null;
    if (!card) return;
    var node = card.querySelector('[data-bind="td-off-job"]');
    if (!node) return;
    if (!message) { node.hidden = true; node.textContent = ''; node.setAttribute('data-job-state', 'idle'); return; }
    node.hidden = false;
    node.textContent = String(message);
    node.setAttribute('data-job-state', status || 'idle');
  } catch (_) {}
}

function _renderJobStatus(canvasEl) {
  try {
    if (!canvasEl) return;
    var job = canvasEl._tdOfflineCacheJob;
    if (!job || !job.message) { _setJobStatus(canvasEl, 'idle', ''); return; }
    // The code must survive a repaint: it is what marks a STALE warning as
    // ours to clear. Dropping it here made every later render fall back to
    // comparing localized copy, which stops matching across a locale switch.
    _setJobStatus(canvasEl, job.status || 'idle', job.message || '', job.code || '');
  } catch (_) {}
}

/* ── Last-cache signature (per draft) ───────────────────────────────
   "Trip changed since last cache" has to survive a reload, so a successful
   cache run records a signature of the inputs it covered. LOCAL-ONLY derived
   state (no user content): one JSON map of draftKey → signature under ONE key.
   The draft key comes from tdDraftKey() — the designer's single key seam — so
   two trips never invalidate each other.

   A MISSING entry means "no cache run recorded yet", never "stale": a trip
   that was never cached must not be accused of being out of date; its forecast
   row already says "Not saved yet". */
var OFFLINE_CACHE_SIG_KEY = 'td_offline_cache_sig';

/** Which draft this canvas belongs to (the trip-scoped bucket for signatures). */
function _offlineDraftBucket(canvasEl) {
  try {
    if (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function') {
      var k = window.tdDraftKey();
      if (k) return String(k);
    }
  } catch (_) { /* fall through to the canvas/default bucket */ }
  try {
    if (canvasEl && canvasEl.__tdDraftKey) return String(canvasEl.__tdDraftKey);
  } catch (_) { /* fall through */ }
  return 'td_shell_designer_draft';
}

function _readOfflineSigMap() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return {};
    var raw = localStorage.getItem(OFFLINE_CACHE_SIG_KEY);
    var parsed = raw ? JSON.parse(raw) : null;
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (_) { return {}; }
}

/**
 * What a cache run covers, as a stable string: every forecast target cell in
 * trip order, the applied route id, the trip window, and the map area. Order is
 * part of the signature on purpose — reordering a multi-stop trip needs a fresh
 * cache even when the set of places is unchanged.
 *
 * Answers '' when there is no trip to describe, so an empty canvas can neither
 * be recorded as cached nor reported stale.
 */
function _offlineCacheSignature(st, canvasEl) {
  if (!st || typeof st !== 'object') return '';
  var parts = [];
  var targets = _collectForecastTargets(st) || [];
  for (var i = 0; i < targets.length; i++) {
    parts.push(Number(targets[i].lat).toFixed(3) + ',' + Number(targets[i].lon).toFixed(3));
  }
  if (st.routeId !== null && st.routeId !== undefined && st.routeId !== '') {
    parts.push('r:' + String(st.routeId));
  }
  parts.push('d:' + String(st.startDate || ''));
  parts.push('n:' + String(typeof st.durationDays === 'number' ? st.durationDays : ''));
  try {
    var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
    if (bbox) parts.push('b:' + _bboxKey(bbox));
  } catch (_) { /* the area is one input among several */ }
  return parts.join('|');
}

/** True when this trip's cached inputs no longer match its current ones. */
function _offlineCacheStale(canvasEl, st) {
  var sig = _offlineCacheSignature(st || _canvasTripState(canvasEl), canvasEl);
  if (!sig) return false;
  var map = _readOfflineSigMap();
  var stored = map[_offlineDraftBucket(canvasEl)];
  return !!stored && stored !== sig;
}

/**
 * The card's ONE staleness answer for PAINTING: this trip's stored cache
 * signature no longer matches its inputs. Read by every paint path (the
 * render and the async map-probe settle) so the badge, the lead, the CTA and
 * the job line state the same fact. The probe used to repaint with no
 * staleness input at all, so a settled read put "Ready offline" back over
 * "Needs re-cache" and re-hid the CTA while the job line still said the trip
 * had changed (user report 2026-11-17: "why it says ready offline if trip
 * changed since last cache … I don't see the cache or download").
 */
function _offlinePaintStale(canvasEl, st) {
  try { return !!_offlineCacheStale(canvasEl, st || _canvasTripState(canvasEl)); } catch (_) { return false; }
}

/** Record the current inputs as cached (called by every successful cache run). */
function _markOfflineCacheCurrent(canvasEl, st) {
  var sig = _offlineCacheSignature(st || _canvasTripState(canvasEl), canvasEl);
  if (!sig) return;
  var map = _readOfflineSigMap();
  map[_offlineDraftBucket(canvasEl)] = sig;
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      localStorage.setItem(OFFLINE_CACHE_SIG_KEY, JSON.stringify(map));
    }
  } catch (_) { /* storage unavailable — staleness is simply not remembered */ }
}

globalThis.tdOfflineCacheSignature = function tdOfflineCacheSignature(st, canvasEl) {
  return _offlineCacheSignature(st || _canvasTripState(canvasEl), canvasEl);
};

globalThis.tdMarkOfflineCacheCurrent = function tdMarkOfflineCacheCurrent(canvasEl, st) {
  _markOfflineCacheCurrent(canvasEl, st || _canvasTripState(canvasEl));
};

globalThis.tdSetOfflineCacheJobStatus = function tdSetOfflineCacheJobStatus(canvasEl, status, message, code) {
  _setJobStatus(canvasEl, status, message, code);
};

globalThis.tdCacheEverything = function tdCacheEverything(canvasEl, opts) {
  opts = opts || {};
  if (!canvasEl || typeof canvasEl.querySelector !== 'function' || typeof window === 'undefined') {
    return Promise.resolve(0);
  }
  var card = canvasEl.querySelector('#td-canvas-offline');
  var btn = (opts.manageButton === false || !card) ? null : card.querySelector('#td-off-cache-all');
  var state = _canvasTripState(canvasEl);

  var locations = _collectForecastTargets(state);
  var idleLabel = btn ? String(btn.textContent || '') : '';
  function setBusy(on, label) {
    if (!btn) return;
    btn.disabled = !!on;
    if (btn.setAttribute) btn.setAttribute('aria-busy', on ? 'true' : 'false');
    btn.textContent = on
      ? (label || _t('designer.offline.cacheAllBusy', 'Caching…'))
      : (idleLabel || _t('designer.offline.cacheAll', 'Cache everything'));
  }
  var forceRefresh = !!opts.forceRefresh;
  var targets = [];
  for (var ti = 0; ti < locations.length; ti++) {
    var lp = locations[ti];
    var needs = true;
    try {
      var rr = _readTripForecast(lp);
      needs = forceRefresh ? true : !(rr && rr.state === 'saved');
    } catch (_) { needs = true; }
    if (needs) targets.push(lp);
  }
  var totalForecasts = targets.length;
  var startMsg = totalForecasts > 0
    ? _t('designer.offline.cacheProgress', 'Caching {done}/{total}…', { done: 0, total: totalForecasts })
    : _t('designer.offline.cacheAllBusy', 'Caching…');
  if (totalForecasts > 0 || opts.showProgressWhenNothing) setBusy(true, startMsg);
  if (totalForecasts > 0) _setJobStatus(canvasEl, 'running', startMsg);
  if (typeof opts.onProgress === 'function') {
    try { opts.onProgress({ phase: 'forecast', done: 0, total: totalForecasts }); } catch (_) {}
  }

  var fcFailed = 0;
  var chain = Promise.resolve();
  if (typeof window.cachedRpc === 'function') {
    for (var i = 0; i < targets.length; i++) {
      (function (idx, loc) {
        chain = chain.then(function () {
          return window.cachedRpc(FORECAST_DAYS_METHOD, loc, 'auto', false, { forceRefresh: forceRefresh })
            .then(function () { return true; }, function () { fcFailed++; return false; });
        }).then(function () {
          var done = idx + 1;
          var progLabel = _t('designer.offline.cacheProgress', 'Caching {done}/{total}…', { done: done, total: totalForecasts });
          setBusy(true, progLabel);
          _setJobStatus(canvasEl, 'running', progLabel);
          if (typeof opts.onProgress === 'function') {
            try { opts.onProgress({ phase: 'forecast', done: done, total: totalForecasts }); } catch (_) {}
          }
        });
      })(i, targets[i]);
    }
  }

  var mapBtn = card ? card.querySelector('#td-cache-readiness-action') : null;
  var mapBtnHidden = !!(mapBtn && mapBtn.hidden);
  return chain.then(function () {
    // NEARBY REUSE IS WRITTEN, not merely implied: the fetch loop stores one
    // entry per target (the first place in a <=50 km group), so every other
    // place in that group now gets the SAME payload copied to its own key.
    // Without this, creating a trip cached the anchor's weather while the
    // destination chip still read "No forecast cached" — the reuse rule only
    // ran when that chip happened to repaint (user report 2026-11-17).
    try {
      if (typeof globalThis.tdEnvAliasNearbyTripForecasts === 'function') {
        globalThis.tdEnvAliasNearbyTripForecasts(state);
      }
    } catch (_) { /* the stored count below already reflects the anchor copies */ }
    var ok = 0;
    for (var j = 0; j < locations.length; j++) {
      try { if (_readTripForecast(locations[j]).state !== 'none') ok++; } catch (_) {}
    }
    var mapWillDownload = !!(mapBtn && !mapBtn.hidden);
    var mapDeferredMetered = false;
    if (mapWillDownload) {
      try {
        var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
        var est = bbox && typeof tdCacheEstimate === 'function' ? tdCacheEstimate(bbox) : (bbox ? estimateArea(bbox) : null);
        var bytes = est ? ((typeof est.bytes === 'number') ? est.bytes : ((est.kb || 0) * 1024)) : 0;
        var cellular = !!(typeof window !== 'undefined' && window.NetworkMonitor && typeof window.NetworkMonitor.isCellular === 'function' && window.NetworkMonitor.isCellular());
        if (cellular && bytes >= 5 * 1024 * 1024) mapDeferredMetered = true;
      } catch (_) { mapDeferredMetered = false; }
    }
    if (typeof opts.onProgress === 'function') {
      try { opts.onProgress({ phase: (mapWillDownload && !mapDeferredMetered) ? 'map' : 'done', done: totalForecasts, total: totalForecasts, map: mapWillDownload && !mapDeferredMetered }); } catch (_) {}
    }
    var mapStarted = false;
    if (mapWillDownload && !mapDeferredMetered) {
      _setJobStatus(canvasEl, 'running', _t('designer.offline.cacheMapProgress', 'Caching map…'));
      try { mapBtn.click(); mapStarted = true; } catch (_) {}
    } else if (mapDeferredMetered) {
      _setJobStatus(canvasEl, 'warning', _t('designer.offline.meteredDeferred', 'Map download skipped on cellular data — download it from the Offline & freshness card when on Wi-Fi.'));
      if (!opts.silentToast) {
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('designer.offline.meteredDeferred', 'Map download skipped on cellular data — download it from the Offline & freshness card when on Wi-Fi.'), 'info');
          }
        } catch (_) {}
      }
    }
    return { stored: ok, failed: fcFailed, mapStarted: mapStarted, mapDeferredMetered: mapDeferredMetered, total: totalForecasts, totalLocations: locations.length, mapWasAvailable: !mapBtnHidden };
  }).then(function (result) {
    if (opts.manageButton !== false) setBusy(false);
    // A run that stored something makes the trip's cached inputs CURRENT, so
    // the card stops asking to re-cache until the route/window/area changes
    // again. A run that stored nothing must not claim the old cache is current.
    if ((result.stored || 0) > 0 || result.mapStarted) {
      try { _markOfflineCacheCurrent(canvasEl, state); } catch (_) {}
    }
    try { tdRenderOfflineReadiness(canvasEl, state); } catch (_) {}
    try { tdRefreshCacheReadiness(canvasEl); } catch (_) {}
    try {
      var ok = result.stored || 0;
      if (result.mapDeferredMetered) {
        _setJobStatus(canvasEl, 'warning', _t('designer.offline.meteredDeferred', 'Map download skipped on cellular data — download it from the Offline & freshness card when on Wi-Fi.'));
      } else if (ok > 0 || result.mapStarted) {
        var doneMsg = result.failed
          ? _t('designer.offline.cacheBgPartial', 'Some items could not be cached. You can retry from the Offline & freshness card.')
          : (result.mapStarted
            ? _t('designer.offline.cacheBgMapContinuing', 'Forecasts saved. Map download may continue in the background.')
            : _t('designer.offline.cacheAllDone', 'Saved {n} location(s) for offline use', { n: ok }));
        _setJobStatus(canvasEl, result.failed ? 'warning' : 'success', doneMsg);
      } else {
        _setJobStatus(canvasEl, 'error', _t('designer.offline.cacheBgFailed', 'Offline caching did not finish. You can try caching again from the Offline & freshness card.'));
      }
    } catch (_) {}
    try { _renderJobStatus(canvasEl); } catch (_) {}
    try {
      if (typeof tdEnvFetchTripEnvelope === 'function') {
        tdEnvFetchTripEnvelope(state || _canvasTripState(canvasEl));
      }
    } catch (_) {}
    // Announce the pass: the designer and the Briefing mount the same card
    // under different ids, so an event is the only repaint path that reaches
    // every instance after the cache writes. Each surface then adopts the
    // cached copy it now has instead of waiting for another fetch.
    try {
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('weather:updated'));
        window.dispatchEvent(new window.CustomEvent('td:weather-updated'));
      }
    } catch (_) {}
    try {
      if (!opts.silentToast && typeof window.globalShowToast === 'function') {
        var ok2 = result.stored || 0;
        var msg = (ok2 > 0 || result.mapStarted)
          ? _t('designer.offline.cacheAllDone', 'Saved {n} location(s) for offline use', { n: ok2 })
          : _t('designer.offline.cacheBgFailed', 'Offline caching did not finish. You can try caching again.');
        window.globalShowToast(msg, (ok2 > 0 || result.mapStarted) ? (result.failed ? 'warning' : 'success') : 'warning');
      }
    } catch (_) {}
    result.valueOf = function () { return result.stored || 0; };
    return result;
  }).catch(function (err) {
    if (opts.manageButton !== false) setBusy(false);
    try { _setJobStatus(canvasEl, 'error', _t('designer.offline.cacheBgFailed', 'Offline caching did not finish. You can try caching again from the Offline & freshness card.')); } catch (_) {}
    try { _renderJobStatus(canvasEl); } catch (_) {}
    throw err;
  });
};


globalThis.tdProbeOfflineMapArea = function tdProbeOfflineMapArea(canvasEl) {
  var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
  if (!bbox) return Promise.resolve(false);
  var w = (typeof window !== 'undefined') ? window : null;
  if (!w || !w.mapLeaflet || typeof w.mapLeaflet.checkCacheCoverage !== 'function') {
    return Promise.resolve(false);
  }
  var bboxKey = _bboxKey(bbox);
  return readMapArea(bbox).then(function (area) {
    var stateKey = (area && area.state) || 'unknown';
    if (stateKey === 'unknown') return false;
    _lastMapState = stateKey;
    _lastBboxKey = bboxKey;
    return true;
  }).catch(function () { return false; });
};

/** Row-chip copy for a coverage state key — the ONE mapping (the probe, the
 *  timeout escape and the no-seam branch all read it). */
/** Forecast-side state label for the collapsed summary (the row's own chip
 *  copy: a stored copy is "Saved" whether live or not; "Outdated" and "Needs
 *  signal" are the two states worth naming in one line). */
function _forecastStateLabel(stateKey) {
  if (stateKey === 'outdated') return _t('designer.offline.state.outdated', 'Outdated');
  if (stateKey === 'none') return _t('designer.offline.state.none', 'Needs signal');
  return _t('designer.offline.state.saved', 'Saved');
}

/** Map-side state label for the collapsed summary. The verdict's two
 *  non-coverage states (`off`, `empty`) have their own words; every coverage
 *  key goes through the ONE row mapping. */
function _mapSummaryLabel(stateKey) {
  if (stateKey === 'off') return _t('designer.offline.state.off', 'Unavailable');
  if (stateKey === 'empty') return _t('designer.offline.state.empty', 'No location');
  return _stateLabel(stateKey);
}

function _stateLabel(stateKey) {
  if (stateKey === 'ready') return _t('designer.offline.state.ready', 'Ready');
  if (stateKey === 'partial') return _t('designer.offline.state.partial', 'Partial');
  if (stateKey === 'missing') return _t('designer.offline.state.missing', 'Not cached');
  if (stateKey === 'checking') return _t('designer.offline.state.checking', 'Checking…');
  // "Not checked" (not "Unknown"): the chip describes the CHECK, and the ship the
  // user reported saw this word while the truth was simply "not cached yet" — a
  // verdict that reads as a fact about the area. The notice directly below
  // carries the action that resolves it.
  return _t('designer.offline.state.unknown', 'Not checked');
}

/** Identity of an area, so a reading is reused only for the SAME bbox (a new
 *  location moves the bounds, and its coverage is a different fact).
 *
 *  The bbox is the [south, west, north, east] ARRAY mapLeaflet.bboxForPoints
 *  returns — the object form below is kept for any future producer. Reading only
 *  `bbox.south`/`bbox.west` on an array yielded '?,?,?,?' for EVERY area, so one
 *  reading was reused across all of them and the card kept painting the previous
 *  area's measured state after the user moved the trip (user report: "when I
 *  change the Where section … it doesn't seem to be updated"). */
function _bboxKey(bbox) {
  if (!bbox) return '';
  var pick = function (idx, key) {
    var v = (bbox[key] != null) ? bbox[key] : bbox[idx];
    return (typeof v === 'number' && isFinite(v)) ? v.toFixed(4) : '?';
  };
  var key = [pick(0, 'south'), pick(1, 'west'), pick(2, 'north'), pick(3, 'east')].join(',');
  // An area we could not read is not an identity: never reuse a reading on it.
  return key === '?,?,?,?' ? '' : key;
}

/** Paint the measured map state on the row + the verdict, and remember it for
 *  the next render. `area` carries the price when the probe returned one. */
function _paintMapState(canvasEl, card, forecastRead, stateKey, bboxKey, area) {
  _lastMapState = stateKey;
  _lastBboxKey = bboxKey || _lastBboxKey;
  _setState(card.querySelector('[data-bind="td-off-map-state"]'), stateKey, _stateLabel(stateKey));
  if (area && typeof area.bytes === 'number') {
    var areaBox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
    _setSub(card, 'td-off-map-sub', _mapSubText(area), _mapSubTitle(area, areaBox));
  }
  // The settle repaints the badge LATER than the render, so it reuses the
  // staleness answer that render recorded. Reading it fresh here would have no
  // trip state to read and would silently overwrite the render's verdict.
  _paintVerdict(card, forecastRead, stateKey, canvasEl._tdOfflineStale === true);
  if (typeof tdRefreshCacheReadiness === 'function') {
    // The notice takes `null` to mean "there is nothing to cache", and an
    // unmeasurable area is NOT that: passing the probe's `null` through for an
    // 'unknown' verdict hid the notice (and with it the only download path) —
    // which is the state the user reported as "it says Unknown … and [there is
    // no] option to download it". A state object with no counts is enough for
    // the notice: it prices the area itself from the same bbox.
    var bboxForNotice = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
    var noticeCov = area || (bboxForNotice ? { state: stateKey } : null);
    try { tdRefreshCacheReadiness(canvasEl, noticeCov); } catch (_) { /* notice is optional */ }
  }
}

/**
 * Run ONE coverage read for this area.
 *
 * Three failure modes are closed here, all of which left the row on
 * "Checking…" (the state the user reported as stuck):
 *   1. the seam THROWS synchronously (checkCacheCoverage can — a missing SW /
 *      Cache API throws inside mapLeaflet), which used to escape this whole
 *      render function before any `.then` ran,
 *   2. the read never settles — a promise with no outcome leaves the row
 *      checking forever, so a timer answers "Unknown" after a bounded wait,
 *   3. a newer render supersedes this one — its token wins and this read is
 *      dropped instead of overwriting fresher data.
 * "Unknown" is the honest answer in (1) and (2): the area was not measured.
 */
function _probeMapArea(canvasEl, card, bbox, bboxKey, forecastRead) {
  var token = (canvasEl._tdOfflineToken = (canvasEl._tdOfflineToken || 0) + 1);
  var settled = false;
  var timer = null;
  var finish = function (stateKey, area) {
    if (settled) return;
    settled = true;
    if (timer) { try { clearTimeout(timer); } catch (_) {} }
    if (canvasEl._tdOfflineToken !== token) return; // a newer render won
    _paintMapState(canvasEl, card, forecastRead, stateKey, bboxKey, area);
  };
  if (typeof setTimeout === 'function') {
    timer = setTimeout(function () { finish('unknown', null); }, MAP_PROBE_TIMEOUT_MS);
  }
  var probe = null;
  try {
    probe = readMapArea(bbox);
  } catch (_) {
    finish('unknown', null);
    return;
  }
  Promise.resolve(probe).then(function (area) {
    finish((area && area.state) || 'unknown', area || null);
  }).catch(function () {
    finish('unknown', null);
  });
}

/**
 * Re-measure this trip's map area NOW: forget the reading remembered for it and
 * render the card again (the fresh probe then paints the row + the verdict).
 *
 * The distinction matters. A plain re-render reuses the remembered reading —
 * correct when the AREA is unchanged and the fact cannot have changed — but a
 * finished download changes the area's coverage WITHOUT changing its identity,
 * so the card had no way to learn the answer and kept the pre-download state
 * until something unrelated re-rendered it (user report: "just downloaded the
 * map successfully but it says that it is partially downloaded"). Both this
 * button and the download's own settle path ask here, so one rule answers
 * "forget what you knew and look again".
 */
globalThis.tdRefreshOfflineReadiness = function tdRefreshOfflineReadiness(canvasEl) {
  if (!canvasEl) return;
  _lastMapState = null;
  _lastBboxKey = '';
  tdRenderOfflineReadiness(canvasEl, _canvasTripState(canvasEl));
};

// Last measured coverage, so a re-render (a state change, a weather event) can
// paint the verdict immediately instead of flashing "checking".
var _lastMapState = null;
// The area that reading belongs to: it is reused only for the SAME bbox, so
// moving the trip's location re-measures instead of reporting the old area.
var _lastBboxKey = '';
// The verdict level of the last paint, so the card condenses on the ARRIVAL at
// "Ready offline" rather than on every ready paint (see `_paintVerdict`).
// Cleared by a fresh mount (`tdWireOfflineReadiness`): arriving at a surface is
// an arrival at ready, same as a verdict that just changed.
var _lastVerdictLevel = '';
// Bounded wait for one coverage read before the row reports "Unknown" — a
// probe that never settles must not leave "Checking…" on screen forever.
var MAP_PROBE_TIMEOUT_MS = 6000;

// Bounded wait for the coverage SEAM itself (the shell's map modules resolve
// asynchronously). ~2.8s, then "Unknown" becomes a verdict instead of a
// not-yet; `_seamAbsent` keeps later renders from spinning through the cycle
// again, and a seam that finally appears clears both.
var SEAM_RETRY_MS = 350;
var SEAM_RETRY_MAX = 8;
var _seamRetries = 0;
var _seamAbsent = false;
var _seamRetryTimer = null;

function _scheduleSeamRetry(canvasEl, state) {
  if (_seamRetryTimer) { try { clearTimeout(_seamRetryTimer); } catch (_) {} }
  _seamRetryTimer = setTimeout(function () {
    _seamRetryTimer = null;
    if (typeof tdRenderOfflineReadiness === 'function') tdRenderOfflineReadiness(canvasEl, state);
  }, SEAM_RETRY_MS);
}

function _paintVerdict(card, forecastRead, mapState, stale) {
  // Stamp the card as PAINTED (user report 2026-11-17): the Active Trip ships a
  // hidden copy of this card with the template's placeholder copy ("No trip
  // set"), and a footer that mirrors any chip it finds repeated the placeholder
  // as this trip's verdict. Only a measured card may be quoted.
  try { if (card && card.setAttribute) card.setAttribute('data-td-off-painted', '1'); } catch (_) {}
  var v = verdict({ forecast: { state: forecastRead.state }, map: { state: mapState } });
  // A trip whose inputs changed since the cache that covers it can never read
  // "Ready offline": those bytes are real, but they are not THIS trip. The flag
  // is a parameter rather than a post-paint patch because the async map probe
  // settles after the render and repaints the badge.
  var staleTrip = !!stale && v.level !== 'empty';
  if (staleTrip && v.level === 'ready') v = { level: 'partial', missing: [] };
  var chip = card.querySelector('[data-bind="td-off-verdict"]');
  if (chip) {
    chip.setAttribute('data-level', v.level);
    chip.textContent = staleTrip
      ? _t('designer.offline.verdict.needsRecache', 'Needs re-cache')
      : v.level === 'ready'
        ? _t('designer.offline.verdict.ready', 'Ready offline')
        : v.level === 'empty'
          ? _t('designer.offline.verdict.empty', 'No trip set')
          : v.level === 'partial'
            ? _t('designer.offline.verdict.partial', 'Partly ready')
            : _t('designer.offline.verdict.none', 'Needs connection');
  }
  // The collapsed header states WHAT the verdict covers: the same two chip
  // labels the rows carry, so a collapsed card cannot drift from its body.
  var summary = card.querySelector('[data-bind="td-off-summary"]');
  if (summary) {
    summary.textContent = _t('designer.offline.summary', 'Forecast: {forecast} · Map: {map}', {
      forecast: _forecastStateLabel(forecastRead && forecastRead.state),
      map: _mapSummaryLabel(mapState)
    });
  }
  var lead = card.querySelector('[data-bind="td-off-lead"]');
  if (lead) {
    lead.textContent = staleTrip
      ? _t('designer.offline.cacheStale', 'Trip changed since last cache. Cache everything again so the latest forecasts and map are available offline.')
      : v.level === 'ready'
        ? _t('designer.offline.lead.ready', 'Everything this trip needs is on this device — you can leave the signal behind.')
        : v.level === 'empty'
        ? _t('designer.offline.lead.empty', 'Add a start point and destination to check offline readiness.')
        : (v.level === 'partial'
            ? _t('designer.offline.lead.partial', 'Saved on this device except: {missing}.', { missing: _missingLabel(v.missing) })
            : _t('designer.offline.lead.none', 'Little of this trip is available offline yet: {missing}.', { missing: _missingLabel(v.missing) }));
  }
  // When everything the card measures is already stored, the one-press CTA has
  // no job: "Cache everything" sitting next to "Ready offline" invites a press
  // that cannot change a single byte (user report 2026-11-12: "if all the
  // elements are already cached the CTA cache everything makes no sense"). It
  // is hidden rather than disabled — a dimmed button still reads as an action —
  // and it returns by itself the moment the verdict drops below ready, because
  // this runs on every render AND on every probe settle. On "No trip set" it
  // stays, since that verdict is about the trip, not about storage.
  // A STALE trip keeps the CTA visible: re-caching is exactly the action its
  // verdict asks for, and this is the only control that can satisfy it.
  var cacheAllBtn = card.querySelector('#td-off-cache-all');
  if (cacheAllBtn) cacheAllBtn.hidden = (v.level === 'ready' && !staleTrip);
  // The card condenses itself when it BECOMES "Ready offline" (user request
  // 2026-11-17: "if ready offline, collapse this automatically"). Ready is the
  // one verdict whose body only restates the header, so leaving it expanded
  // spends three rows confirming one sentence. This is a TRANSITION, not a
  // standing rule: a user can expand a ready card to read it and repaints
  // leave it open (the explicit choice is persisted and not fought), while
  // the next return to ready condenses it again. Any other verdict keeps the
  // older default when no preference is stored — expand, so missing pieces
  // stay visible.
  // An EXPLICIT choice always wins, and this pass never writes the preference.
  // The automatic condense used to call tdSetOfflineCard — which PERSISTS — so
  // a user who expanded a ready card had that expansion overwritten by the
  // next ready paint and re-collapsed on the next mount; the card could not be
  // opened (user report 2026-11-17: "I cannot expand this manually"). The
  // default now applies only while the user has never chosen ('true' collapsed
  // / '' expanded is their answer, and the stored state stands).
  // A READY TRIP CONDENSES THE CARD (user request 2026-12-08: "if ready offline
  // . we can auto collapse this"). The body exists to be READ while something
  // is still missing; with everything the trip needs on the device the card is
  // a settled line, and the header already states it — "Offline & freshness ·
  // Ready offline · Forecast: Saved · Map: Ready".
  //
  // It condenses on the ARRIVAL, not as a standing rule: the paint that first
  // finds the trip ready (or the first paint on a fresh mount —
  // `tdWireOfflineReadiness` clears the memory) condenses it, and later ready
  // paints leave the card alone, so a user who opens it to read the rows keeps
  // it open while they read. It condenses again the next time the trip becomes
  // ready. Any other verdict never forces the EXPANDED state on someone who
  // collapsed it: the older default (expanded, so missing pieces stay visible)
  // applies only while the user has never chosen.
  var arrivedReady = v.level === 'ready' && _lastVerdictLevel !== 'ready';
  _lastVerdictLevel = v.level;
  if (arrivedReady || !_tdOfflineHasStoredPref()) {
    _applyOfflineCardState(card, v.level === 'ready');
  }
  var checked = card.querySelector('[data-bind="td-off-checked"]');
  if (checked) checked.textContent = _t('designer.offline.checked', 'Checked {when}', { when: _clock(Date.now()) });
}

/* ── The card's collapse/expand toggle ───────────────────────────────
   ONE owner for the state: the header IS the toggle (`.td-insp-head` +
   role=button, the canonical pattern the Conditions / sun / Quick-Risks cards
   use), and the collapsed flag lives in exactly two places — the card's
   `.collapsed` class and the header's `aria-expanded` — plus one persisted
   key. Same 'true'/'' encoding as the presets banner (`td_presets_collapsed`),
   so the two persisted disclosures in this view are read and written the same
   way. Restored at MOUNT (`tdRestoreOfflineCardState`, mount.mjs) because the
   canvas is rebuilt on every step switch while the class is not. */
var OFFLINE_CARD_KEY = 'td_offline_collapsed';

function _tdOfflineStoredPref() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    return localStorage.getItem(OFFLINE_CARD_KEY);
  } catch (_) { return null; }
}

function _tdOfflineHasStoredPref() {
  return _tdOfflineStoredPref() !== null;
}

/**
 * Apply the collapsed state to the card (and persist it).
 *
 * The VERDICT badge travels with the toggle — the header keeps it visible, so
 * a collapsed card still states whether the trip is ready to leave the signal
 * behind; only the three rows + the Re-check foot hide.
 */
/**
 * Paint the collapsed state onto the card WITHOUT persisting it — the one
 * place the class and `aria-expanded` are written, so they can never drift.
 * Applied BOTH ways on purpose: a mount that reuses a card (a step switch
 * rebuilds the canvas in some paths, not the card) must be able to EXPAND a
 * card the previous mount collapsed, which "only ever add the class" cannot.
 */
function _applyOfflineCardState(canvasEl, collapsed) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var card = canvasEl.id === 'td-canvas-offline' ? canvasEl : canvasEl.querySelector('#td-canvas-offline');
  if (!card || !card.classList) return;
  var isCollapsed = !!collapsed;
  card.classList.toggle('collapsed', isCollapsed);
  var header = card.querySelector('#td-off-head-toggle');
  if (header && typeof header.setAttribute === 'function') {
    header.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
  }
  // The disclosure also decides WHO offers the trip-area download: this notice
  // (sentence + action together) while the card is open, the WHERE row's own
  // control while its body is unreachable. Collapsing used to leave the row's
  // control waiting for the next coverage read — i.e. a user who collapsed the
  // card had no download path until something unrelated re-measured the area.
  if (typeof tdRefreshAreaDownloadControl === 'function') {
    try { tdRefreshAreaDownloadControl(canvasEl); } catch (_) { /* best-effort */ }
  }
}

globalThis.tdSetOfflineCard = function tdSetOfflineCard(canvasEl, collapsed) {
  var isCollapsed = !!collapsed;
  _applyOfflineCardState(canvasEl, isCollapsed);
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      localStorage.setItem(OFFLINE_CARD_KEY, isCollapsed ? 'true' : '');
    }
  } catch (_) { /* storage unavailable — the state still applies in-session */ }
};

/** Flip from what the header says it is now (never from a local mirror). */
globalThis.tdToggleOfflineCard = function tdToggleOfflineCard(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var header = canvasEl.querySelector('#td-off-head-toggle');
  if (!header || typeof header.getAttribute !== 'function') return;
  tdSetOfflineCard(canvasEl, header.getAttribute('aria-expanded') !== 'false');
};

/** Re-apply the persisted state on a freshly built canvas (mount / step switch). */
globalThis.tdRestoreOfflineCardState = function tdRestoreOfflineCardState(canvasEl) {
  if (!canvasEl) return;
  var pref = _tdOfflineStoredPref();
  if (pref !== null) {
    // Explicit choice wins: 'true' collapsed, '' expanded. Never written back.
    _applyOfflineCardState(canvasEl, pref === 'true');
    return;
  }
  // No explicit choice: default to collapsed when the verdict is ready offline,
  // expanded otherwise. The verdict chip may already carry the measured level on
  // a painted/reused card; paint will re-apply as it computes the verdict.
  var card = canvasEl.id === 'td-canvas-offline' ? canvasEl : canvasEl.querySelector('#td-canvas-offline');
  var chip = card && card.querySelector ? card.querySelector('[data-bind="td-off-verdict"]') : null;
  var level = chip && chip.getAttribute ? chip.getAttribute('data-level') : '';
  _applyOfflineCardState(canvasEl, level === 'ready');
};

/**
 * Wire the card: the Re-check action plus the events that change its answer
 * (a new forecast, a reconnect, a reconnect from the OS). Idempotent — mount
 * runs per canvas, and a re-mount replaces the listeners it owns.
 */
/**
 * Attach the header disclosure, once per header element.
 *
 * Click AND Enter/Space, because the header is a div with role=button, not a
 * native control. Called from the card's own RENDER as well as from the
 * designer's wiring pass: the same card is mounted by the Active Trip, which
 * never runs that pass, and an unwired header is a control that cannot act.
 */
function _wireOfflineCardHead(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var head = canvasEl.querySelector('#td-off-head-toggle');
  if (!head || typeof head.getAttribute !== 'function') return;
  if (head.getAttribute('data-wired') !== null) return;
  head.setAttribute('data-wired', '');
  head.addEventListener('click', function () { tdToggleOfflineCard(canvasEl); });
  head.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tdToggleOfflineCard(canvasEl);
    }
  });
}

globalThis.tdWireOfflineReadiness = function tdWireOfflineReadiness(canvasEl) {
  if (!canvasEl) return;
  // A fresh mount is a fresh arrival: the first verdict this surface measures is
  // allowed to condense a ready card, exactly as a verdict CHANGE is.
  _lastVerdictLevel = '';
  // The header disclosure: wired here with the card's other controls (this is
  // the function mount calls), guarded per element so a re-wire cannot stack
  // listeners.
  _wireOfflineCardHead(canvasEl);
  // A fresh mount measures for real; never inherit the previous canvas's read.
  _lastMapState = null;
  _lastBboxKey = '';
  var btn = canvasEl.querySelector('#td-off-recheck');
  if (btn && btn.getAttribute('data-wired') === null) {
    btn.setAttribute('data-wired', '');
    btn.addEventListener('click', function () {
      if (typeof tdRefreshCacheReadiness === 'function') {
        try { tdCacheReadinessReset(); } catch (_) { /* latch is best-effort */ }
      }
      try {
        var job = canvasEl._tdOfflineCacheJob;
        if (job && job.status !== 'running') _setJobStatus(canvasEl, 'idle', '');
      } catch (_) {}
      tdRefreshOfflineReadiness(canvasEl);
    });
  }
  if (canvasEl._tdOfflineUnwire) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  var onEvent = function () {
    try { tdRenderOfflineReadiness(canvasEl, _canvasTripState(canvasEl)); } catch (_) {}
  };
  window.addEventListener('weather:updated', onEvent);
  window.addEventListener('td:weather-updated', onEvent);
  window.addEventListener('online', onEvent);
  window.addEventListener('offline', onEvent);
  canvasEl._tdOfflineUnwire = function () {
    try { window.removeEventListener('weather:updated', onEvent); } catch (_) {}
    try { window.removeEventListener('td:weather-updated', onEvent); } catch (_) {}
    try { window.removeEventListener('online', onEvent); } catch (_) {}
    try { window.removeEventListener('offline', onEvent); } catch (_) {}
  };
};

/**
 * Returns a short subtext describing what will be cached in the background
 * after CREATE TRIP / UPDATE, when caching is still needed (e.g. "and cache map (3 MB)
 * for offline use"). Empty string when nothing is pending or unavailable.
 */
globalThis.tdGetPendingOfflineCacheHint = function tdGetPendingOfflineCacheHint(state, canvasEl) {
  try {
    if (!state || typeof state !== 'object') return '';
    // NO edit-mode exemption (user report 2026-11-19: the bar that says
    // "Update and continue" cached nothing and said nothing about it). An
    // update rewrites the trip the forecast and the cached tiles describe, so
    // it is exactly when a re-cache is owed — see the matching gate in
    // wiring.mjs's shouldCache.
    var w = (typeof window !== 'undefined') ? window : null;
    var offlineOn = !!(w && typeof w.isOfflineSupportAllowed === 'function' && w.isOfflineSupportAllowed());
    if (!offlineOn) return '';
    var sum = (typeof tdOfflineCacheSummary === 'function') ? (tdOfflineCacheSummary(state, canvasEl) || {}) : {};
    var fcNeeded = !!(sum.forecast && sum.forecast !== 'off' && sum.forecast !== 'saved');
    var mapNeeded = !!(sum.map && sum.map !== 'off' && sum.map !== 'ready' && sum.map !== 'empty');
    var stale = false;
    try { stale = !!(canvasEl && _offlineCacheStale(canvasEl, state)); } catch (_) {}
    if (!fcNeeded && !mapNeeded && !stale) return '';

    var mapSize = '';
    if (mapNeeded) {
      try {
        var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
        if (bbox) {
          var est = null;
          if (typeof tdCacheEstimate === 'function') est = tdCacheEstimate(bbox);
          else est = estimateArea(bbox);
          if (est) {
            var bytes = (typeof est.bytes === 'number') ? est.bytes : ((typeof est.kb === 'number') ? est.kb * 1024 : 0);
            mapSize = formatBytes(bytes) || '';
          }
        }
      } catch (_) { mapSize = ''; }
    }

    if (fcNeeded && mapNeeded) {
      if (mapSize) {
        // The hint states BOTH halves of what Create trip does: the forecast is
        // refreshed first (wiring.mjs fires tdEnvRefreshTripForecast), then the
        // refreshed reading is what gets cached. Saying only "will cache"
        // described the storage and hid the fetch (user request 2026-11).
        return _t('designer.offline.cacheHintBothSize',
          'Forecast refreshes, then it & the map ({size}) cache offline when you save.',
          { size: mapSize });
      }
      return _t('designer.offline.cacheHintBoth',
        'Forecast refreshes, then it & the map cache offline when you save.');
    }
    if (mapNeeded) {
      if (mapSize) {
        return _t('designer.offline.cacheHintMapSize',
          'Map ({size}) will cache offline when you save.',
          { size: mapSize });
      }
      return _t('designer.offline.cacheHintMap',
        'Map will cache offline when you save.');
    }
    if (fcNeeded) {
      return _t('designer.offline.cacheHintForecast',
        'Forecast refreshes, then caches offline when you save.');
    }
    return _t('designer.offline.cacheHintStale',
      'Trip changed — forecast refreshes, then it & the map cache offline when you save.');
  } catch (_) { return ''; }
};
