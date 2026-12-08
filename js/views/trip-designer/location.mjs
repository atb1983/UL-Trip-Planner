/* location.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
// The trip's point chain in route order — the ONE owner (js/route-ui-helpers.mjs)
// shared with the Trip Map Preview card, so the distance strip and the preview
// can never disagree about which points the trip has.
import { orderedTripPoints, routeLinePoints, haversineKm } from '../../route-ui-helpers.mjs';

// ── Distance ALONG an applied route's line ────────────────────────────────
// A loaded/imported route carries its own geometry. Measuring the chain's pins
// with chords states a distance nobody travels: the two end pins of a 14 km
// loop sit 3.9 km apart (user report: "14.4 km but here: when I loaded the
// route it says less"). Map each chain point to its nearest vertex and read the
// cumulative distance there; no line keeps the chord fallback untouched.
function _tdRoutePathKm(route) {
  var line = [];
  try { line = routeLinePoints(route) || []; } catch (_) { line = []; }
  if (!Array.isArray(line) || line.length < 2) return null;
  var cum = [0];
  for (var i = 1; i < line.length; i++) {
    cum.push(cum[i - 1] + haversineKm(line[i - 1].lat, line[i - 1].lon, line[i].lat, line[i].lon));
  }
  return { line: line, cum: cum };
}
function _tdRouteKmAt(path, pt) {
  if (!path || !pt || typeof pt.lat !== 'number' || typeof pt.lon !== 'number') return null;
  var best = -1;
  var bestD2 = Infinity;
  var latScale = 111320;
  var lonScale = 111320 * Math.cos(pt.lat * Math.PI / 180);
  for (var i = 0; i < path.line.length; i++) {
    var c = path.line[i];
    var dLat = (c.lat - pt.lat) * latScale;
    var dLon = (c.lon - pt.lon) * lonScale;
    var d2 = dLat * dLat + dLon * dLon;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  return best >= 0 ? path.cum[best] : null;
}

globalThis.tdLooksLikeCoords = function tdLooksLikeCoords(str) {
  if (!str) return false;
  return /^-?\d{1,2}\.?\d*\s*,\s*-?\d{1,3}\.?\d*$/.test(String(str).trim());
};

globalThis.tdHomeCoords = function tdHomeCoords() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) { /* best-effort */ }
  return null;
};

globalThis.tdIsHomeCoords = function tdIsHomeCoords(lat, lon) {
  var home = tdHomeCoords();
  return !!(home && Math.abs(home.lat - lat) < 0.01 && Math.abs(home.lon - lon) < 0.01);
};

globalThis.tdGetAvailableUserLocation = function tdGetAvailableUserLocation() {
  if (typeof window === 'undefined') return null;
  var loc = window.userlocation || window.userLocation || window.__userLocation;
  if (!loc && typeof localStorage !== 'undefined') {
    try {
      var raw = localStorage.getItem('userlocation') ||
                localStorage.getItem('user_location') ||
                localStorage.getItem('userLocation') ||
                localStorage.getItem('ul_user_location');
      // Also check the canonical location-store keys (set by dashboard geolocation flow).
      if (!raw) {
        var coordsRaw = localStorage.getItem('user_location_coords');
        var nameRaw = localStorage.getItem('user_location_name');
        if (coordsRaw) {
          try {
            var coords = JSON.parse(coordsRaw);
            if (coords && typeof coords.lat === 'number' && typeof coords.lon === 'number') {
              loc = { lat: coords.lat, lon: coords.lon, name: nameRaw || '', locationName: nameRaw || '' };
            }
          } catch (_) {}
        } else if (nameRaw) {
          loc = { name: nameRaw, locationName: nameRaw };
        }
      } else {
        if (raw.startsWith('{')) loc = JSON.parse(raw);
        else loc = { name: raw };
      }
    } catch (_) {}
  }
  if (!loc) return null;

  // Always prefer the canonical reverse-geocoded name if available,
  // even when coordinates came from a window global or legacy key.
  var _displayName = null;
  try {
    if (typeof localStorage !== 'undefined') {
      var cn = localStorage.getItem('user_location_name');
      if (cn && !tdLooksLikeCoords(cn)) _displayName = cn;
    }
  } catch (_) {}

  if (typeof loc === 'object') {
    var lat = loc.lat != null ? Number(loc.lat) : (loc.latitude != null ? Number(loc.latitude) : null);
    var lon = loc.lon != null ? Number(loc.lon) : (loc.lng != null ? Number(loc.lng) : (loc.longitude != null ? Number(loc.longitude) : null));
    var name = loc.name || loc.locationName || loc.city || loc.label || (lat != null && lon != null ? (lat.toFixed(4) + ', ' + lon.toFixed(4)) : '');
    // Prefer the canonical reverse-geocoded name over anything else.
    var finalName = _displayName || name;
    if (lat != null && lon != null) {
      return { lat: lat, lon: lon, name: finalName || (lat.toFixed(4) + ', ' + lon.toFixed(4)), locationName: finalName || (lat.toFixed(4) + ', ' + lon.toFixed(4)) };
    } else if (finalName) {
      return { name: finalName, locationName: finalName, lat: null, lon: null };
    }
  } else if (typeof loc === 'string' && loc.trim()) {
    return { name: _displayName || loc.trim(), locationName: _displayName || loc.trim(), lat: null, lon: null };
  }
  return null;
};

globalThis.tdResolveHomeLocation = function tdResolveHomeLocation() {
  var home = null;
  try {
    if (typeof window !== 'undefined' && window.globalLocationStore
        && typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
      home = window.globalLocationStore.getHomeLocationFlat();
    }
  } catch (_) { /* best-effort */ }
  if (!home && typeof window !== 'undefined' && window.localStorage) {
    // Canonical pair FIRST (user report 2026-09): the Forecast widget
    // resolves home from user_location_coords / user_location_name and
    // shows live data, while the designer env card read "No forecast for
    // this location yet" because this resolver only knew the legacy
    // td_home_location key — which SetLocationPanel explicitly removes
    // when it writes the canonical pair. If the store isn't loaded yet
    // (include-pipeline load-order race) the designer must still resolve
    // "My Location" to real coords, or its fetch RPC geocodes the bare
    // label and fails. Same precedence as GlobalLocationStore: canonical
    // keys, then legacy td_home_location.
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coordParsed = JSON.parse(coordRaw);
        if (coordParsed && typeof coordParsed.lat === 'number' &&
            (typeof coordParsed.lon === 'number' || typeof coordParsed.lng === 'number')) {
          var coordName = window.localStorage.getItem('user_location_name') || '';
          home = { lat: coordParsed.lat, lon: coordParsed.lon || coordParsed.lng, name: coordName };
        }
      }
    } catch (_) { /* swallow */ }
    if (!home) {
      try {
        var raw = window.localStorage.getItem('td_home_location');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed.lat === 'number') {
            home = { lat: parsed.lat, lon: parsed.lon || parsed.lng, name: parsed.city || parsed.name || '' };
          }
        }
      } catch (_) { /* swallow */ }
    }
  }
  return (home && typeof home.lat === 'number' && typeof home.lon === 'number') ? home : null;
};

globalThis.tdResolveOriginCoords = function tdResolveOriginCoords(state) {
  if (!state) return null;
  var lat = null, lon = null;
  if (typeof state.originLat === 'number') lat = state.originLat;
  if (typeof state.originLon === 'number') lon = state.originLon;
  if ((lat == null || lon == null) && state.originObj
      && typeof state.originObj.lat === 'number' && typeof state.originObj.lon === 'number') {
    lat = state.originObj.lat; lon = state.originObj.lon;
  }
  if ((lat == null || lon == null) && typeof state.origin === 'string') {
    var cm = state.origin.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
    if (cm) { lat = parseFloat(cm[1]); lon = parseFloat(cm[2]); }
  }
  return (lat != null && lon != null) ? { lat: lat, lon: lon } : null;
};

globalThis.tdResolveForecastLocation = function tdResolveForecastLocation(state) {
  if (!state || !state.origin) return null;

  var locKey = tdEnvSelectedLocKey(state);
  if (locKey !== 'origin') {
    var payload = tdEnvLocPayload(state, locKey);
    if (payload) return payload;
    // Selected location no longer resolvable (cleared field) → fall back
    // to the origin chain below rather than returning null.
  }

  var homeMatch = tdResolveHomeMatch(state);
  if (homeMatch) {
    return { lat: homeMatch.lat, lon: homeMatch.lon, name: homeMatch.name || state.originName || 'Home' };
  }

  // Any known coords → send the object so the provider skips geocoding.
  var coords = tdResolveOriginCoords(state);
  if (coords) {
    return { lat: coords.lat, lon: coords.lon, name: state.originName || String(state.origin) };
  }
  return state.origin;
};

/** Does this resolved forecast payload carry real coordinates? */
function _tdPayloadHasCoords(p) {
  return !!p && typeof p === 'object'
    && typeof p.lat === 'number' && typeof p.lon === 'number'
    && isFinite(p.lat) && isFinite(p.lon);
}

/**
 * Forward-geocode ONE place name to { lat, lon, name } — or null.
 *
 * The shared LocationCoordinator when it is loaded (it owns the geocode RPC +
 * its own shape check), else the server's REAL forward-geocode method
 * (`validateLocation` — a name string in, `{success, name, lat, lon, valid}`
 * out, the same method the location picker's own validation face is built on).
 * The `geocode` method the coordinator calls internally is kept as the LAST
 * resort for any deployment that publishes it, but it is not in this server's
 * RPC method set, so on its own it answered “unknown method” and every
 * name-only point silently stayed unplaced.
 *
 * A failed or absent geocode (offline, service down, unknown name) is null,
 * never a guess.
 */
function _tdForwardGeocode(name) {
  try {
    var n = String(name == null ? '' : name).trim();
    if (!n) return Promise.resolve(null);
    var resolveFn = null;
    if (typeof window !== 'undefined' && window.LocationCoordinator
        && typeof window.LocationCoordinator.resolve === 'function') {
      resolveFn = window.LocationCoordinator.resolve.bind(window.LocationCoordinator);
    } else if (typeof window !== 'undefined'
        && typeof window.cachedRpc === 'function') {
      resolveFn = function (q) {
        return window.cachedRpc('validateLocation', q, { ttl: 21600 }).then(function (res) {
          return (res && typeof res.lat === 'number' && typeof res.lon === 'number')
            ? { lat: res.lat, lon: res.lon, name: res.name || q } : null;
        }).catch(function () {
          if (!window.API || typeof window.API.rpc !== 'function') return null;
          return window.API.rpc('geocode', q).then(function (res) {
            return (res && typeof res.lat === 'number' && typeof res.lon === 'number')
              ? { lat: res.lat, lon: res.lon, name: res.name || q } : null;
          });
        });
      };
    } else if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
      resolveFn = function (q) {
        return window.API.rpc('validateLocation', q).then(function (res) {
          return (res && typeof res.lat === 'number' && typeof res.lon === 'number')
            ? { lat: res.lat, lon: res.lon, name: res.name || q } : null;
        });
      };
    }
    if (!resolveFn) return Promise.resolve(null);
    return Promise.resolve(resolveFn(n)).then(function (res) {
      if (!res || typeof res.lat !== 'number' || typeof res.lon !== 'number'
          || !isFinite(res.lat) || !isFinite(res.lon)) return null;
      return { lat: res.lat, lon: res.lon, name: res.name || n };
    }).catch(function () { return null; });
  } catch (_) { return Promise.resolve(null); }
}

/* ── Placing the trip's NAMED points ────────────────────────────────────
 *
 * A WHERE point can be stored as a LABEL with no coordinates: a suggested
 * preset fills its destination from a saved route's or a favourite place's
 * NAME, and the manual entry path stores a typed place name as-is. Such a point
 * cannot be drawn or measured, and the trip's chain — `orderedTripPoints`
 * drops a point with no coordinates — collapses to its first point, so the Trip
 * Map Preview showed a single origin pin with an empty action bar, the distance
 * strip had nothing to measure, and the route record CREATE TRIP saved carried
 * an endpoint that could never be placed (user report: “I have a start point and
 * destination … it is not loading the route selected. we need to save as a
 * route when the user creates a trip, even if the route it is not calculated”).
 *
 * This is the ONE seam that gives a label its coordinates, cheapest source
 * first and never a guess:
 *   1. a saved route whose NAME is the point's label — its own endpoint knows
 *      where it goes, so a preset's destination is placed with no network call;
 *   2. the existing forward-geocode (`_tdForwardGeocode` — LocationCoordinator,
 *      else the `geocode` RPC), the same lookup the weather path already runs
 *      for a name-only start point, and the same one ActiveTripView uses to
 *      place its coordinate-less stops.
 *
 * The label itself is never rewritten (the user's own words stay on the pill),
 * a failed lookup leaves the point exactly as it was, and each label is tried
 * ONCE per session mount: `_tdPlaceAttempts` keys on field + label, so a
 * repaint cannot re-fire a lookup and a renamed point gets its own attempt.
 * The result is enrichment of a point that had no position — not an edit to the
 * trip chain, so a calculated/library route is deliberately left alone (same
 * rule tdResolveForecastPayloadArgs follows).
 */
var _tdPlaceAttempts = {};
globalThis._tdResetPlaceAttempts = function _tdResetPlaceAttempts() { _tdPlaceAttempts = {}; };

/** Write a point's coordinates when the lookup really answered with a pair. */
function _tdPlaceWrite(state, field, coords) {
  var lat = coords && coords.lat;
  var lon = coords && coords.lon;
  if (typeof lat !== 'number' || !isFinite(lat) || typeof lon !== 'number' || !isFinite(lon)) return false;
  state[field + 'Lat'] = lat;
  state[field + 'Lon'] = lon;
  return true;
}

/** A saved route with this exact name — its endpoint is where the name is. */
function _tdSavedRouteEndpoint(name, atEnd) {
  var lower = String(name == null ? '' : name).trim().toLowerCase();
  if (!lower) return null;
  var routes = (typeof tdReadSavedRoutes === 'function') ? tdReadSavedRoutes() : [];
  for (var i = 0; i < routes.length; i++) {
    var r = routes[i];
    if (!r || String(r.name || '').trim().toLowerCase() !== lower) continue;
    var wps = Array.isArray(r.waypoints) ? r.waypoints : [];
    var located = [];
    for (var j = 0; j < wps.length; j++) {
      var w = wps[j];
      if (w && typeof w.lat === 'number' && isFinite(w.lat)
          && typeof w.lon === 'number' && isFinite(w.lon)) located.push(w);
    }
    if (!located.length) continue;
    return atEnd ? located[located.length - 1] : located[0];
  }
  return null;
}

/** Every surface that reads the chain, repainted after a point is placed. */
function _tdRepaintAfterPlacement(canvasEl, state) {
  if (!canvasEl || canvasEl.isConnected === false) return;
  try { if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, state); } catch (_) {}
  try { if (typeof tdRefreshDetailPillLabels === 'function') tdRefreshDetailPillLabels(canvasEl); } catch (_) {}
  try { if (typeof tdRefreshCanvasMapPreview === 'function') tdRefreshCanvasMapPreview(canvasEl, state); } catch (_) {}
  try { if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(canvasEl, state); } catch (_) {}
  try { if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl); } catch (_) {}
}

/**
 * Place every NAMED trip point that has no coordinates. Best-effort and
 * idempotent: returns the number of points placed synchronously (a saved-route
 * match), and repaints once when an answer — synchronous or geocoded — lands.
 */
globalThis.tdPlaceNamedTripPoints = function tdPlaceNamedTripPoints(canvasEl, state) {
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  if (!canvasEl || !st) return 0;
  var fields = ['origin', 'destination'];
  if (Array.isArray(st.destinations)) {
    for (var s = 0; s < st.destinations.length; s++) fields.push('destination-' + (s + 1));
  }
  var placed = 0;
  var pending = [];
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    var label = String(st[field + 'Name'] || st[field] || '').trim();
    if (!label || label === 'My Location') continue;                       // nothing to place
    if (typeof tdLooksLikeCoords === 'function' && tdLooksLikeCoords(label)) continue;
    if (typeof st[field + 'Lat'] === 'number' && typeof st[field + 'Lon'] === 'number') continue; // already placed
    var key = field + '|' + label.toLowerCase();
    if (_tdPlaceAttempts[key]) continue;                                   // tried, or in flight
    _tdPlaceAttempts[key] = true;
    var exact = _tdSavedRouteEndpoint(label, field !== 'origin');
    if (exact) {
      if (_tdPlaceWrite(st, field, exact)) placed++;
      continue;
    }
    pending.push({ field: field, label: label });
  }
  if (placed) _tdRepaintAfterPlacement(canvasEl, st);
  if (pending.length) {
    Promise.all(pending.map(function (p) {
      return _tdForwardGeocode(p.label).then(function (coords) {
        return coords ? _tdPlaceWrite(st, p.field, coords) : false;
      });
    })).then(function (answers) {
      for (var a = 0; a < answers.length; a++) { if (answers[a]) _tdRepaintAfterPlacement(canvasEl, st); }
    }).catch(function () { /* offline / unknown name: the point stays as it is */ });
  }
  return placed;
};

/**
 * The ARGS a weather RPC may be called with — coordinates, or nothing.
 *
 * The weather methods take an OBJECT ({ lat, lon, name }); a bare place NAME
 * used to travel straight into them, where the server's schema rejected it
 * (HTTP 400 "expected object, received string") and the card silently kept its
 * placeholder values. User rule: "for getting the weather it is more reliable
 * if we send the coordinates". So a name-only location is forward-geocoded
 * ONCE, and the answer is written back onto the trip state's origin:
 *
 *   · the fetch, every AppCache / readForecast key and every later resolution
 *     then describe the SAME place (they all key on this same payload), so the
 *     device copy is found again after a reload;
 *   · the next fetch needs no geocode.
 *
 * A LIBRARY / calculated route is deliberately NOT invalidated: this is
 * enrichment of a start point that had no coordinates, not a user edit to the
 * trip chain (tdSetField would drop a calculated route that still describes
 * the trip).
 *
 * The answer may be SYNCHRONOUS or a promise, and the caller must handle both:
 * a location whose coordinates are already known (the common case — a picker
 * result, a home match, a coordinate string) resolves in the SAME TICK, so the
 * fetch this feeds still starts synchronously and the fetch bookkeeping
 * (throttle keys, the in-flight flag) lands where it always did. Only a
 * name-only location — the one case that needs a geocode — is deferred, which
 * is exactly the case that previously had to be deferred to work at all.
 *
 * @returns {{lat:number, lon:number, name:string}|Promise<{lat:number,
 *   lon:number, name:string}|null>|null} null when no coordinates can be
 *   established and no name can be geocoded — the caller must then make NO
 *   call, so a nameless place can never produce an invented forecast.
 */
globalThis.tdResolveForecastPayloadArgs = function tdResolveForecastPayloadArgs(state) {
  var payload = tdResolveForecastLocation(state);
  if (_tdPayloadHasCoords(payload)) return payload;
  var name = (typeof payload === 'string')
    ? payload
    : (payload && typeof payload.name === 'string' ? payload.name : '');
  name = String(name == null ? '' : name).trim();
  if (!name) return null;
  return _tdForwardGeocode(name).then(function (coords) {
    if (!coords) return null;
    // Write the geocoded coords back ONLY for the START POINT, which is the
    // place this write-back was ever about: the origin's coordinates are the
    // trip's own home/start fields, so a name-only start point gets them once
    // and every later fetch + cache key describes the same place.
    //
    // The selected FORECAST location is a different question from "which fields
    // may this seam write", and conflating the two corrupted the trip: a
    // refresh of a name-only DESTINATION resolved its own name and then parked
    // those coordinates on `state.originLat/Lon`, moving the user's start point
    // to the destination (measured in the served app: origin 38.98,-3.93 became
    // 39.16,-4.68 after one ↻ on a destination selection). A destination has its
    // own fields, and the seam that PLACES a named WHERE point is
    // `tdPlaceNamedTripPoints` — not the weather fetch, which must never edit
    // the trip's chain (a chain edit has its own invalidation contract).
    var selKey = (state && typeof tdEnvSelectedLocKey === 'function')
      ? tdEnvSelectedLocKey(state) : 'origin';
    if (state && (!selKey || selKey === 'origin')) {
      state.originLat = coords.lat;
      state.originLon = coords.lon;
      if (coords.name && !state.originName) state.originName = coords.name;
    }
    return { lat: coords.lat, lon: coords.lon, name: coords.name || name };
  });
};

globalThis.tdOpenLocationPicker = function tdOpenLocationPicker(canvasEl, field) {
  if (!canvasEl) return;
  var target = field || 'origin';
  globalThis._tdPickerField = target;
  var panel = document.getElementById('td-picker-panel');
  if (!panel) return;

  // Tear down any previous instance + surface before re-rendering.
  if (_tdPickerApi && typeof _tdPickerApi.destroy === 'function') {
    try { _tdPickerApi.destroy(); } catch (_) {}
    globalThis._tdPickerApi = null;
  }

  // Render the canonical SetLocationPicker surface (owns header, input,
  // validation, chips, map preview, and apply action) inside the drawer.
  panel.innerHTML = '<div class="td-location-picker-body">' + _tdBuildLocationPickerHtml(target) + '</div>';
  panel.hidden = false;
  // Trigger CSS transition by forcing layout then adding .open.
  void panel.offsetWidth;
  panel.classList.add('open');

  _tdInitLocationPicker(canvasEl, target);

  // Escape closes the drawer (bound once; the component's own Escape
  // handling on the input/map stays scoped to those controls).
  if (!_tdPickerEscapeBound) {
    globalThis._tdPickerEscapeBound = true;
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && _tdPickerField) { tdCloseLocationPicker(); }
    });
  }
};

globalThis.tdCloseLocationPicker = function tdCloseLocationPicker() {
  var panel = document.getElementById('td-picker-panel');
  if (panel) { panel.classList.remove('open'); }
  // Remove panel after transition completes.
  setTimeout(function () {
    if (panel && !panel.classList.contains('open')) { panel.hidden = true; }
  }, 350);
  // Release the canonical picker instance (rescues the shared map modal).
  if (_tdPickerApi && typeof _tdPickerApi.destroy === 'function') {
    try { _tdPickerApi.destroy(); } catch (_) {}
    globalThis._tdPickerApi = null;
  }
  globalThis._tdPickerField = null;
};

globalThis.tdRenderLocationPills = function tdRenderLocationPills(canvasEl, state) {
  if (!canvasEl || !state) return;
  var pillOrigin = canvasEl.querySelector('#td-pill-origin');
  var pillDest = canvasEl.querySelector('#td-pill-dest');
  var originText = canvasEl.querySelector('#td-pill-origin-text');
  var destText = canvasEl.querySelector('#td-pill-dest-text');
  if (pillOrigin && originText) {
    var display = tdOriginLabel(state);

    if (display && display.length > 0) {
      originText.textContent = display.length > 28 ? display.substring(0, 27) + '…' : display;
      pillOrigin.classList.add('filled');
      // A FILLED pill must not keep the empty-state i18n hook: the locale
      // walker resolves `data-i18n` into the placeholder and would overwrite
      // the real place name on the next language pass. The renderer is the one
      // owner of both directions (filled → text + no hook, empty → hook back).
      if (originText.removeAttribute) originText.removeAttribute('data-i18n');
    } else {
      originText.textContent = tdResolveBadgeText('designer.where.origin.empty', 'Set start point');
      pillOrigin.classList.remove('filled');
      if (originText.setAttribute) originText.setAttribute('data-i18n', 'designer.where.origin.empty');
    }
  }

  if (pillDest && destText) {
    var dVal = state.destination || '';
    var dDisplay = '';
    if (state.destinationName && !tdLooksLikeCoords(state.destinationName)) dDisplay = state.destinationName;
    else if (dVal && !tdLooksLikeCoords(dVal)) dDisplay = dVal;
    else if (dVal) dDisplay = 'Pinned location';  // coords only – show friendly fallback

    if (dDisplay && dDisplay.length > 0) {
      destText.textContent = dDisplay.length > 28 ? dDisplay.substring(0, 27) + '…' : dDisplay;
      pillDest.classList.add('filled');
      // Same rule as the start pill: `.filled` reveals the pencil/clear, and
      // the empty-state hook must go with the empty state it describes.
      if (destText.removeAttribute) destText.removeAttribute('data-i18n');
    } else {
      destText.textContent = tdResolveBadgeText('designer.where.dest.empty', 'Add end point (optional)');
      pillDest.classList.remove('filled');
      if (destText.setAttribute) destText.setAttribute('data-i18n', 'designer.where.dest.empty');
    }
  }

  // ── Extra destination pills (state.destinations array) ────────────────
  var extraContainer = canvasEl.querySelector('#td-extra-dests');
  if (extraContainer && state.destinations && state.destinations.length > 0) {
    var extraPills = extraContainer.querySelectorAll('.td-location-pill-extra');
    for (var ep = 0; ep < extraPills.length; ep++) {
      var epIdx = ep;
      var epText = extraPills[ep].querySelector('.td-pill-text');
      var epInput = extraPills[ep].querySelector('input[type="hidden"]');
      if (!epText) continue;
      var epVal = state.destinations[epIdx] || (epInput ? epInput.value : '') || '';
      var epDisplay = epVal;
      // Check if there's a cached name for this extra destination.
      var nameKey = 'destination-' + (epIdx + 1) + 'Name';
      if (state[nameKey] && !tdLooksLikeCoords(state[nameKey])) epDisplay = state[nameKey];
      else if (epVal && !tdLooksLikeCoords(epVal)) epDisplay = epVal;
      else if (!epVal) epDisplay = '';

      if (epDisplay && epDisplay.length > 0) {
        epText.textContent = epDisplay.length > 22 ? epDisplay.substring(0, 21) + '…' : epDisplay;
        extraPills[ep].classList.add('filled');
      } else {
        epText.textContent = tdResolveBadgeText('designer.where.stop.empty', 'Stop {n}').replace('{n}', String(epIdx + 1));
        extraPills[ep].classList.remove('filled');
      }
    }
  }

  // The reorder affordances follow the list they reorder: up on the first stop
  // and down on the last would move nothing, so those buttons are hidden
  // (tdSyncStopMoveButtons is the one owner of that rule).
  if (typeof tdSyncStopMoveButtons === 'function') {
    try { tdSyncStopMoveButtons(canvasEl); } catch (_) { /* best-effort */ }
  }
  // A stop added THROUGH a gap lands at the end of the chain first (the picker
  // creates the next slot); move it into the gap the user chose before the road
  // redraws, so the road never shows it in the wrong place.
  if (canvasEl._tdInsertStopAt > 0 && typeof tdApplyPendingStopInsert === 'function') {
    try { tdApplyPendingStopInsert(canvasEl); } catch (_) { /* the stop stays appended */ }
  }

  // Keep the straight-line route-distance readout in sync with the pills.
  if (typeof tdSyncRouteShapeUi === 'function') {
    try { tdSyncRouteShapeUi(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  if (typeof tdRefreshRouteDistance === 'function') {
    try { tdRefreshRouteDistance(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  // The WHERE section's mode + route actions follow the same chain, so they
  // refresh from the same place: the trigger demotes to a quiet link once a
  // starting point exists (two-way exclusion with a loaded route), and the
  // Calculate / Save pair mirrors the map card on the new chain.
  if (typeof tdRefreshRouteBarMode === 'function') {
    try { tdRefreshRouteBarMode(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  if (typeof tdRefreshRouteActions === 'function') {
    try { tdRefreshRouteActions(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  // The chain's PREREQUISITE rides with the pills it gates: the end point
  // cannot exist without a start point, so the destination pill's disabled
  // state is refreshed wherever the pills are (ONE owner — tdRefreshWhereGates).
  if (typeof tdRefreshWhereGates === 'function') {
    try { tdRefreshWhereGates(canvasEl, state); } catch (_) { /* best-effort */ }
  }
};

/**
 * The WHERE chain's one prerequisite: an end point needs a start point.
 *
 * The end point is a FIELD on a chain, not a builder trigger, so it stays on
 * screen (unlike Add-stop, which HIDES without an end point) — disabled, and
 * with an accessible name that states the prerequisite rather than the action,
 * because "Add end point" over a dead pill tells a screen reader nothing about
 * why it does not respond.
 *
 * The observable is the same `tdOriginLabel` the pills renderer paints the
 * start pill with, so "the start point is set" cannot mean two things.
 */
globalThis.tdRefreshWhereGates = function tdRefreshWhereGates(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var pill = canvasEl.querySelector('#td-pill-dest');
  if (!pill) return;
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  var originSet = !!(st && typeof tdOriginLabel === 'function' && tdOriginLabel(st));
  var needsOrigin = tdResolveBadgeText('designer.where.dest.needsOrigin', 'Set a start point first');
  if (pill.classList && typeof pill.classList.toggle === 'function') {
    pill.classList.toggle('is-gated', !originSet);
  }
  pill.setAttribute('aria-disabled', originSet ? 'false' : 'true');
  pill.setAttribute('aria-label', originSet
    ? tdResolveBadgeText('designer.where.dest.aria', 'Set end point')
    : needsOrigin);
  if (originSet) {
    if (pill.removeAttribute) pill.removeAttribute('title');
  } else {
    pill.setAttribute('title', needsOrigin);
  }
};

/** Is the destination pill gated right now? The ONE read the handlers guard on
 *  (the attribute the gate writes), so a state change and a click can never
 *  disagree about whether the end point is reachable. */
function _tdDestPillGated(pill) {
  if (!pill || typeof pill.getAttribute !== 'function') return false;
  return pill.getAttribute('aria-disabled') === 'true';
}

globalThis.tdClearStartPoint = function tdClearStartPoint(canvasEl) {
  if (!canvasEl) return;
  var st = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (!st) return;
  // The start point anchors the chain. An end point and every stop sit AFTER
  // it, so with the start gone they describe a route that cannot exist (user
  // request: "the destination and stops points will be discarded too") — the
  // same cascade the end point's own clear already applies to the stops.
  st.origin = '';
  st.originName = '';
  st.originLat = null;
  st.originLon = null;
  st.originObj = null;
  st.destination = '';
  st.destinationName = '';
  st.destinationLat = null;
  st.destinationLon = null;
  st.destinationObj = null;
  st.startElev = null;
  st.endElev = null;
  if (typeof tdClearExtraStops === 'function') tdClearExtraStops(canvasEl);
  // A calculated line was derived from this chain — it must not outlive the
  // edit that broke it (same rule every point write applies).
  if (typeof tdInvalidateInlineRoute === 'function') tdInvalidateInlineRoute(canvasEl);
  var originInput = canvasEl.querySelector('#td-origin');
  if (originInput) originInput.value = '';
  var destInput = canvasEl.querySelector('#td-dest');
  if (destInput) destInput.value = '';
  if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, st);
  if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(canvasEl, st);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
  if (typeof globalShowToast === 'function') {
    globalShowToast(tdResolveBadgeText('designer.where.origin.cleared', 'Start point cleared'), 'info');
  }
};

/**
 * Remove the start point — always through the shared confirmation.
 *
 * Removing the start point is the one WHERE edit that takes other fields with
 * it, so it always asks first (user request) and the message NAMES the cascade
 * instead of asking an abstract "are you sure". The sentence adapts: with an
 * end point or stops present it spells out that they go too; with nothing
 * downstream it says only that a new start point can be set.
 */
globalThis.tdRequestClearStartPoint = function tdRequestClearStartPoint(canvasEl) {
  if (!canvasEl) return;
  var st = (typeof tdGetState === 'function') ? tdGetState() : null;
  var stopCount = (st && Array.isArray(st.destinations)) ? st.destinations.length : 0;
  var endSet = !!(st && (st.destination || typeof st.destinationLat === 'number'));
  var doClear = function () { tdClearStartPoint(canvasEl); };
  // Nothing set → nothing to remove, and nothing to confirm.
  if (!st || !tdOriginLabel(st)) { return; }
  var title = tdResolveBadgeText('designer.where.origin.clearTitle', 'Remove the start point?');
  var message = (endSet || stopCount > 0)
    ? tdResolveBadgeText('designer.where.origin.clearMessage',
      'The end point and every stop are discarded with it, along with any route you calculated.')
    : tdResolveBadgeText('designer.where.origin.clearMessageSolo', 'You can set a new one at any time.');
  var confirmLabel = tdResolveBadgeText('designer.where.origin.clearConfirm', 'Remove start point');
  var cancelLabel = tdResolveBadgeText('designer.action.cancel', 'Cancel');
  if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
    try {
      window.globalShowConfirmDialogV2({
        title: title, message: message, confirmLabel: confirmLabel,
        cancelLabel: cancelLabel, type: 'danger', onConfirm: doClear
      });
      return;
    } catch (_) { /* fall through */ }
  }
  if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
    try {
      window.globalShowConfirmDialog(title, message, confirmLabel, cancelLabel, doClear);
      return;
    } catch (_) { /* fall through */ }
  }
  doClear();
};

// Compact km formatting: one decimal below 10 km, whole km from there on.
globalThis._tdDistFmt = function _tdDistFmt(km) {
  if (typeof km !== 'number' || !isFinite(km) || km < 0) return '';
  if (km < 10) return String(Math.round(km * 10) / 10);
  return String(Math.round(km));
};

// Straight-line (haversine) distance between the trip's selected points in
// route order — origin → extra stops → end point. No geocoding/API: purely
// the stored lat/lon pairs. Skips points without coordinates and duplicate
// (≈0 km) picks, so the shown segments + total always represent real gaps
// between known places (user request: segment + total, no API).
// Draw the little roadmap from the chain's pills (user request 2026-11-18:
// "add a litte road map and link the locations"). One node per filled pill, in
// travel order, joined by a dashed road; each node focuses and reveals the pill
// it stands for, so the picture and the form stay one thing. It reads the
// PILLS, not the state: whatever the chain shows is what the road shows.
// The roadmap's three role icons — SOLID art (user request 2026-11-18: "make
// the stroke svgs solid (or filled)"), `currentColor` so the CSS role tint
// decides the colour. Filled shape + hairline stroke keeps the outline crisp
// where a shape has no area of its own (the flag's pole). Static strings on
// purpose: the renderer must never build one of these from a place name.
var TD_ROADMAP_ICON_BOX = 'class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
var TD_ROADMAP_ICON_START = '<svg ' + TD_ROADMAP_ICON_BOX + '><circle cx="12" cy="12" r="8"></circle><circle cx="12" cy="12" r="3"></circle></svg>';
var TD_ROADMAP_ICON_STOP = '<svg ' + TD_ROADMAP_ICON_BOX + '><rect x="7.5" y="7.5" width="9" height="9" rx="1.5" transform="rotate(45 12 12)"></rect></svg>';
var TD_ROADMAP_ICON_END = '<svg ' + TD_ROADMAP_ICON_BOX + '><path d="M5 21V4"></path><path d="M5 4h14l-3 4.5 3 4.5H5z"></path></svg>';

// THE ROADMAP NODE MENU (user request 2026-11-18: "maybe the user can click and
// we show the options of edit, remove, or move to the left or right"). It is a
// PRESENTATION of the pill's own controls: Edit opens the same picker the pill
// opens, Remove clicks the pill's own clear/remove control, and the move items
// click the pill's own ↑/↓ buttons. Nothing here writes state, so the chain and
// the road can never disagree about what an action does.
var _tdRoadmapMenuEl = null;
var _tdRoadmapMenuNode = null;

function _tdRoadmapMenuClose() {
  if (_tdRoadmapMenuEl) {
    _tdRoadmapMenuEl.hidden = true;
    _tdRoadmapMenuEl.textContent = '';
  }
  if (_tdRoadmapMenuNode && typeof _tdRoadmapMenuNode.setAttribute === 'function') {
    _tdRoadmapMenuNode.setAttribute('aria-expanded', 'false');
  }
  _tdRoadmapMenuNode = null;
}

function _tdRoadmapMenuEnsure() {
  if (_tdRoadmapMenuEl && _tdRoadmapMenuEl.parentNode) return _tdRoadmapMenuEl;
  var doc = (typeof document !== 'undefined') ? document : null;
  if (!doc || typeof doc.createElement !== 'function' || !doc.body) return null;
  var el = doc.createElement('div');
  el.className = 'td-roadmap-menu';
  el.id = 'td-roadmap-menu';
  el.setAttribute('role', 'menu');
  el.hidden = true;
  doc.body.appendChild(el);
  _tdRoadmapMenuEl = el;
  return el;
}

function _tdRoadmapMenuItem(menu, key, fallback, icon, onPick) {
  var doc = document;
  var b = doc.createElement('button');
  b.type = 'button';
  b.className = 'td-roadmap-menu-item';
  b.setAttribute('role', 'menuitem');
  var ico = doc.createElement('span');
  ico.className = 'td-roadmap-menu-ico';
  ico.setAttribute('aria-hidden', 'true');
  ico.textContent = icon;
  b.appendChild(ico);
  var label = doc.createElement('span');
  label.textContent = (typeof tdI18nText === 'function') ? tdI18nText(key, fallback) : fallback;
  b.appendChild(label);
  b.addEventListener('click', function (ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    try { onPick(); } catch (_) { /* the pill's own control reports */ }
    _tdRoadmapMenuClose();
  });
  menu.appendChild(b);
  return b;
}

/* Disable a menu row AND say why, so an impossible move is legible.
 * The hint rides inside the button, so it is part of its accessible name and a
 * screen reader reads the reason with the label rather than a mystery "dimmed". */
function _tdRoadmapMenuDisable(item, disabled, key, fallback) {
  if (!item || !disabled) return;
  if (typeof item.setAttribute === 'function') {
    item.setAttribute('disabled', 'disabled');
    item.setAttribute('aria-disabled', 'true');
  }
  var doc = item.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.createElement !== 'function') return;
  var hint = doc.createElement('span');
  hint.className = 'td-roadmap-menu-hint';
  hint.textContent = (typeof tdI18nText === 'function') ? tdI18nText(key, fallback) : fallback;
  item.appendChild(hint);
}

globalThis.tdOpenRoadmapMenu = function tdOpenRoadmapMenu(canvasEl, node, step) {
  var menu = _tdRoadmapMenuEnsure();
  if (!menu || !node || !step) return;
  _tdRoadmapMenuClose();
  _tdRoadmapMenuNode = node;
  menu.textContent = '';
  var target = step.target;
  var stopsHost = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-extra-dests') : null;
  var isOrigin = !!(target && target.id === 'td-pill-origin');
  var isDest = !!(target && target.id === 'td-pill-dest');
  var field = (target && typeof target.getAttribute === 'function')
    ? target.getAttribute('data-field') : '';
  // A STOP is a pill that feeds the intermediate list. The slot's own FIELD is
  // the durable test: `contains()` answers false whenever the road was built
  // from a snapshot taken before the pill row re-rendered, and the menu then
  // offered no move at all (user report 2026-11-19).
  var isStop = !isOrigin && !isDest
    && ((!!field && /^destination-\d+$/.test(field))
      || !!(stopsHost && target && typeof stopsHost.contains === 'function'
        && stopsHost.contains(target)));

  _tdRoadmapMenuItem(menu, 'designer.where.roadmap.edit', 'Edit', '\u270E', function () {
    if (field && typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, field);
  });
  var up = (typeof target.querySelector === 'function') ? target.querySelector('.td-pill-move--up') : null;
  var down = (typeof target.querySelector === 'function') ? target.querySelector('.td-pill-move--down') : null;
  var extraPills = (stopsHost && typeof stopsHost.querySelectorAll === 'function')
    ? stopsHost.querySelectorAll('.td-location-pill-extra') : null;
  var extraCount = extraPills ? extraPills.length : 0;
  // BOTH moves are always listed (user report 2026-11-19: the popover offered
  // only Edit and Remove), for the START and END too (2026-11-19: the popover
  // should also move the start or end point along the chain), and the direction
  // that cannot happen is DISABLED with its reason spelled out beneath the label
  // — a lone stop, or an endpoint at the edge of the chain, then reads as a rule
  // instead of a broken menu.
  //
  // A stop moves through its own ↑/↓ controls (one reorder implementation).
  // An endpoint has no controls of its own: moving it SWAPS it with the stop it
  // trades places with (tdMoveRouteEnd), which is what "the start is now this
  // place" means.
  // THE OTHER END IS A NEIGHBOUR TOO (user request 2026-11-19: "in this case it
  // should allow me to move left (it would swap the destination and the start
  // points)"). With no stop between them, a destination's left neighbour IS the
  // start, so that move swaps the two ends and reverses the route; the same goes
  // for a start's right neighbour. Only a chain whose far end has no coordinates
  // has nothing to trade with, and only then is the move legitimately blocked.
  var menuState = (typeof tdGetState === 'function') ? tdGetState() : null;
  var _hasCoord = function (v) {
    return v !== undefined && v !== null && v !== '' && isFinite(Number(v));
  };
  // The destination's coordinate keys are `destinationLat` / `destinationLon`
  // (the field list draft.mjs persists); there is no `destLat` on the state, so
  // reading the short name made this check answer false for every real trip.
  var bothEnds = !!(menuState
    && _hasCoord(menuState.originLat) && _hasCoord(menuState.originLon)
    && _hasCoord(menuState.destinationLat) && _hasCoord(menuState.destinationLon));
  var canLeft, canRight, doLeft, doRight;
  if (isOrigin) {
    canLeft = false;                         // nothing before the start
    canRight = extraCount > 0 || bothEnds;   // swap with the first stop, or the end
    doLeft = null;
    doRight = function () { if (typeof tdMoveRouteEnd === 'function') tdMoveRouteEnd(canvasEl, 'origin', 1); };
  } else if (isDest) {
    canLeft = extraCount > 0 || bothEnds;    // swap with the last stop, or the start
    canRight = false;                        // nothing after the end
    doLeft = function () { if (typeof tdMoveRouteEnd === 'function') tdMoveRouteEnd(canvasEl, 'destination', -1); };
    doRight = null;
  } else {
    canLeft = !!(up && !up.hidden);
    canRight = !!(down && !down.hidden);
    doLeft = function () { if (canLeft && typeof up.click === 'function') up.click(); };
    doRight = function () { if (canRight && typeof down.click === 'function') down.click(); };
  }
  var leftItem = _tdRoadmapMenuItem(menu, 'designer.where.roadmap.moveLeft', 'Move left', '\u2190', function () {
    if (doLeft) doLeft();
  });
  var rightItem = _tdRoadmapMenuItem(menu, 'designer.where.roadmap.moveRight', 'Move right', '\u2192', function () {
    if (doRight) doRight();
  });
  _tdRoadmapMenuDisable(leftItem, !canLeft,
    'designer.where.roadmap.moveBlockedLeft', 'Nothing before it to swap with');
  _tdRoadmapMenuDisable(rightItem, !canRight,
    'designer.where.roadmap.moveBlockedRight', 'Nothing after it to swap with');
  _tdRoadmapMenuItem(menu, 'designer.where.roadmap.remove', 'Remove', '\u2715', function () {
    var btn = isOrigin ? canvasEl.querySelector('#td-pill-origin-clear')
      : (isDest ? canvasEl.querySelector('#td-pill-dest-clear')
        : ((target && typeof target.querySelector === 'function')
          ? target.querySelector('.td-pill-remove') : null));
    if (btn && typeof btn.click === 'function') btn.click();
  });

  menu.hidden = false;
  node.setAttribute('aria-expanded', 'true');
  var rect = (typeof node.getBoundingClientRect === 'function') ? node.getBoundingClientRect() : null;
  if (rect) {
    var vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 360;
    var vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 640;
    var margin = 8;
    var menuW = (menu.offsetWidth || menu.getBoundingClientRect().width || 176);
    var menuH = (menu.offsetHeight || menu.getBoundingClientRect().height || 200);
    var left = rect.left + rect.width / 2;
    var half = menuW / 2;
    left = Math.max(margin + half, Math.min(left, vw - margin - half));
    var top = rect.bottom + 6;
    if (top + menuH > vh - margin && rect.top - 6 - menuH >= margin) {
      top = rect.top - 6 - menuH;
    }
    top = Math.max(margin, Math.min(top, vh - margin - menuH));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }
  var first = menu.querySelector('.td-roadmap-menu-item');
  if (first && typeof first.focus === 'function') { try { first.focus(); } catch (_) { /* no focus */ } }
};

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  function _tdRoadmapMenuOutside(ev) {
    if (!_tdRoadmapMenuEl || _tdRoadmapMenuEl.hidden) return;
    if (ev && ev.target && _tdRoadmapMenuEl.contains && _tdRoadmapMenuEl.contains(ev.target)) return;
    if (ev && ev.target === _tdRoadmapMenuNode) return;
    _tdRoadmapMenuClose();
  }
  // CLICK ANYWHERE OUTSIDE DISMISSES (user request 2026-11-18). Both events:
  // a click alone can be swallowed by a surface that stops propagation, and a
  // pointerdown alone misses keyboard-driven activations.
  document.addEventListener('pointerdown', _tdRoadmapMenuOutside, true);
  document.addEventListener('click', _tdRoadmapMenuOutside, true);
  document.addEventListener('keydown', function (ev) {
    if (!_tdRoadmapMenuEl || _tdRoadmapMenuEl.hidden) return;
    if (ev && ev.key === 'Escape') {
      var back = _tdRoadmapMenuNode;
      _tdRoadmapMenuClose();
      if (back && typeof back.focus === 'function') { try { back.focus(); } catch (_) { /* no focus */ } }
    }
  });
}

// ── A long road breaks into rows (user request 2026-12-08) ────────────────
// One endless strip of stops runs off the panel: the tenth waypoint sits past
// the edge, so the route's far end is invisible and a long trip reads as a
// short one. The road is capped at this many nodes per row, and the seam
// between two rows is drawn as a BREAK — a dashed rule with the word for it —
// so the break reads as "this road goes on", never as a second journey.
var TD_ROADMAP_ROW_MAX = 5;

/** How many nodes each row of the road carries, in order. Never leaves a
 *  single node stranded on its own row: a row of one reads as a new route. */
function _tdRoadmapRowSizes(total, max) {
  var cap = (Number.isFinite(max) && max >= 2) ? Math.floor(max) : TD_ROADMAP_ROW_MAX;
  var n = Math.max(0, Math.floor(Number(total) || 0));
  var out = [];
  while (n > 0) {
    var take = Math.min(cap, n);
    if (n - take === 1 && take > 2) take -= 1;
    out.push(take);
    n -= take;
  }
  return out;
}

/** The seam between two rows: two dashed runs around the word for it. */
function _tdRoadmapBreak(doc) {
  var brk = doc.createElement('span');
  brk.className = 'td-roadmap-break';
  brk.setAttribute('role', 'presentation');
  var label = (typeof tdResolveBadgeText === 'function')
    ? tdResolveBadgeText('designer.where.roadmap.continues', 'Route continues')
    : 'Route continues';
  var txt = doc.createElement('span');
  txt.className = 'td-roadmap-break-text';
  txt.textContent = label;
  var a = doc.createElement('span');
  a.className = 'td-roadmap-break-line';
  a.setAttribute('aria-hidden', 'true');
  var b = doc.createElement('span');
  b.className = 'td-roadmap-break-line';
  b.setAttribute('aria-hidden', 'true');
  brk.appendChild(a);
  brk.appendChild(txt);
  brk.appendChild(b);
  return brk;
}

globalThis.tdRenderRouteRoadmap = function tdRenderRouteRoadmap(canvasEl, legKmByPoint) {
  var root = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-route-roadmap') : null;
  if (!root) return;
  var track = canvasEl.querySelector('#td-roadmap-track');
  // The road's facts follow every redraw of the road itself: the chips read
  // the same handles the other route surfaces read, so they are refreshed
  // exactly where the places are.
  if (typeof tdRefreshRouteFacts === 'function') {
    try { tdRefreshRouteFacts(canvasEl); } catch (_) { /* the road stands */ }
  }
  // HOVER OR TAP THE ROAD TO REVEAL THE + (user request 2026-11-18). Bound on
  // the static root, once: the nodes inside are rebuilt on every render, the
  // road is not. A tap on a NODE belongs to that node's own menu.
  if (!root._tdAddReveal && typeof root.addEventListener === 'function') {
    root._tdAddReveal = true;
    root.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (t && typeof t.closest === 'function' && t.closest('.td-roadmap-node')) return;
      if (root.classList && typeof root.classList.toggle === 'function') {
        root.classList.toggle('is-add-open');
      }
    });
  }
  var doc = (typeof document !== 'undefined') ? document : null;
  if (!doc || typeof doc.createElement !== 'function') return;
  // GAP INSERTS ONLY EXIST ONCE THERE IS AN END POINT (user request
  // 2026-11-18: with no end yet, do not offer the middle add at all). A gap's +
  // adds a STOP, and a stop is only part of a route that ends somewhere — with
  // no end, the empty end node IS how the end gets set.
  var capState = (typeof tdStopCapState === 'function') ? tdStopCapState() : null;
  var destSet = !!(capState && capState.destSet);
  // The road renders EVERY position, including an empty start/end (user
  // request 2026-11-18: "only show the roadmap component") — there is no pill
  // row left to set them from, so an empty node IS the control that sets it.
  var slots = [];
  var filledIndex = 0;
  function _pushSlot(target, role, field, emptyKey, emptyText, n) {
    var filled = !!(target && target.classList && typeof target.classList.contains === 'function'
      && target.classList.contains('filled'));
    var textEl = (target && typeof target.querySelector === 'function') ? target.querySelector('.td-pill-text') : null;
    var label = (textEl && textEl.textContent) ? String(textEl.textContent).trim() : '';
    if (!filled || !label) {
      filled = false;
      label = (typeof tdResolveBadgeText === 'function')
        ? tdResolveBadgeText(emptyKey, emptyText) : emptyText;
      // A templated empty label carries {n} ("Stop {n}"), and the dictionary
      // hands it back UNSUBSTITUTED — so an empty stop's node, its aria-label
      // and the gap hints after it all read the literal placeholder (user
      // report 2026-11-18: "it shows (stop (n))"). The number is the stop's
      // position on the road, which is exactly the `s + 1` the caller passes.
      if (n != null) label = String(label).replace('{n}', String(n));
    }
    slots.push({
      target: target, role: role, field: field, filled: filled, label: label,
      filledIndex: filled ? filledIndex++ : -1
    });
  }
  _pushSlot(canvasEl.querySelector('#td-pill-origin'), 'start', 'origin',
    'designer.where.origin.empty', 'Set start point');
  var originSet = !!(slots[0] && slots[0].filled);
  var stopsHost = canvasEl.querySelector('#td-extra-dests');
  if (stopsHost && typeof stopsHost.querySelectorAll === 'function') {
    var stopPills = stopsHost.querySelectorAll('.td-location-pill');
    for (var s = 0; s < stopPills.length; s++) {
      var sp = stopPills[s];
      var sField = (sp && typeof sp.getAttribute === 'function') ? (sp.getAttribute('data-field') || '') : '';
      _pushSlot(sp, 'stop', sField, 'designer.where.stop.empty', 'Stop ' + (s + 1), s + 1);
    }
  }
  // The end point is a step after the start: don't offer "Add end point
  // (optional)" on the roadmap until a start point is set.
  if (originSet) {
    _pushSlot(canvasEl.querySelector('#td-pill-dest'), 'end', 'destination',
      'designer.where.dest.empty', 'Add end point');
  }
  // The road is the route's CONTROL surface now (user request 2026-11-18):
  // Add stop is its last node, so the strip has to exist as soon as a stop
  // could be added — one named point plus an end point is enough.
  // The tail's visibility belongs to tdRefreshAddStopCap: it is the END setter
  // while there is no destination, and it leaves once the end exists (a stop
  // after the end makes no sense — the gap + before it adds stops).
  // ALWAYS on screen: an empty road is where the start and end get set, so
  // hiding it until "enough" points exist would hide the only way in.
  root.hidden = false;
  if (!track) return;
  // ROUND TRIP (user request 2026-11-18): the road draws the way OUT only, so
  // the way back has to be SAID. A dashed return line under the road, ending in
  // an arrow that points at the start, is that statement. With nothing but a
  // start point there is no measured return yet, so the line becomes a spur
  // whose length grows with the trip's distance.
  var retEl = canvasEl.querySelector('#td-roadmap-return');
  if (retEl) {
    var rtState = (typeof tdGetState === 'function') ? tdGetState() : null;
    var isRoundTrip = !!(rtState && (rtState.roundTrip === true || rtState.roundTrip === 'true'));
    var filledCount = 0;
    for (var fsi = 0; fsi < slots.length; fsi++) { if (slots[fsi].filled) filledCount++; }
    retEl.hidden = !isRoundTrip || filledCount === 0;
    if (!retEl.hidden) {
      var spurOnly = filledCount === 1;
      retEl.setAttribute('data-mode', spurOnly ? 'spur' : 'loop');
      var retLbl = (typeof retEl.querySelector === 'function')
        ? retEl.querySelector('#td-roadmap-return-lbl') : null;
      if (retLbl) {
        var retFallback = spurOnly ? 'Out and back' : 'Returns to start';
        var retKey = spurOnly ? 'designer.where.shape.outAndBack' : 'designer.where.shape.hint';
        retLbl.textContent = (typeof tdResolveBadgeText === 'function')
          ? tdResolveBadgeText(retKey, retFallback) : retFallback;
        // The renderer replaces the static label, so the locale hook that would
        // overwrite it must go (same rule the pills follow).
        if (typeof retLbl.removeAttribute === 'function') retLbl.removeAttribute('data-i18n');
      }
      var rtKm = 0;
      try {
        rtKm = (rtState && typeof tdTripDistanceLabel === 'function'
          && typeof tdTripDistanceLabel.km === 'function')
          ? (Number(tdTripDistanceLabel.km(rtState)) || 0) : 0;
      } catch (_) { rtKm = 0; }
      if (retEl.style && typeof retEl.style.setProperty === 'function') {
        if (spurOnly) {
          // Longer trip, longer spur — clamped so a 500 km hop cannot draw a
          // line across the panel.
          retEl.style.setProperty('--td-roadmap-spur', Math.max(34, Math.min(190, 34 + rtKm * 5)) + 'px');
        } else if (typeof retEl.style.removeProperty === 'function') {
          retEl.style.removeProperty('--td-roadmap-spur');
        }
      }
    }
  }
  // Only the TRACK is rebuilt: the road's line and its Add-stop node are static
  // markup, so a re-render can neither drop the control nor duplicate it.
  while (track.firstChild) track.removeChild(track.firstChild);
  // Every node renders into a ROW, row by row, with a break between two rows.
  // The + and the leg km stay with the node they belong to, so nothing is lost
  // at the seam; a one-row road simply has one row in it.
  var rowSizes = _tdRoadmapRowSizes(slots.length, TD_ROADMAP_ROW_MAX);
  if (track.classList && typeof track.classList.toggle === 'function') {
    track.classList.toggle('is-multi-row', rowSizes.length > 1);
  }
  var parentBySlot = [];
  var rowCursor = 0;
  for (var rowIdx = 0; rowIdx < rowSizes.length; rowIdx++) {
    if (rowIdx > 0) track.appendChild(_tdRoadmapBreak(doc));
    var rowEl = doc.createElement('div');
    rowEl.className = 'td-roadmap-row';
    track.appendChild(rowEl);
    for (var rs = 0; rs < rowSizes[rowIdx]; rs++) parentBySlot[rowCursor + rs] = rowEl;
    rowCursor += rowSizes[rowIdx];
  }
  slots.forEach(function (slot, idx) {
    var parent = parentBySlot[idx] || track;
    // INSERT A STOP HERE (user request 2026-11-18: "allow me to add stops in
    // between start and destination as well"): every gap between two placed
    // points gets its own +, so a waypoint can be added where it belongs
    // instead of only at the end of the road.
    if (idx > 0) {
      // THE LEG RIDES THE GAP (user request 2026-11-19): the km describes the
      // TRAVEL between two nodes, so it sits between them, on its own row under
      // the +. Stacked under a node's name it made every node a different
      // height and read as that place's own size.
      var gap = doc.createElement('span');
      gap.className = 'td-roadmap-gap';
      if (destSet) {
      var ins = doc.createElement('button');
      ins.type = 'button';
      ins.className = 'td-roadmap-insert';
      // The gap before an EMPTY end point is the way to SET that end point, so
      // its label says so instead of promising a stop (user request 2026-11-18).
      var insAria = (slots[idx] && !slots[idx].filled && slots[idx].role === 'end')
        ? slots[idx].label
        : ((typeof tdI18nFmt === 'function')
            ? tdI18nFmt('designer.where.roadmap.insertAfter', 'Add a stop after {name}', { name: slots[idx - 1].label })
            : ('Add a stop after ' + slots[idx - 1].label));
      ins.setAttribute('aria-label', insAria);
      ins.setAttribute('title', insAria);
      ins.setAttribute('data-insert-at', String(idx));
      var plus = doc.createElement('span');
      plus.setAttribute('aria-hidden', 'true');
      plus.textContent = '＋';
      ins.appendChild(plus);
      ins.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof tdInsertRouteStop === 'function') tdInsertRouteStop(canvasEl, idx);
      });
      gap.appendChild(ins);
      }
      var legKm = (slot.filled && legKmByPoint && slot.filledIndex > 0
        && Number(legKmByPoint[slot.filledIndex]) > 0)
        ? Number(legKmByPoint[slot.filledIndex]) : 0;
      if (legKm > 0) {
        var leg = doc.createElement('span');
        leg.className = 'td-roadmap-leg ' + (slot.role === 'end' ? 'is-end' : 'is-stop');
        leg.setAttribute('aria-hidden', 'true');
        leg.textContent = _tdDistFmt(legKm) + ' km';
        var prevName = '';
        for (var pk = idx - 1; pk >= 0; pk--) {
          if (slots[pk].filled) { prevName = slots[pk].label; break; }
        }
        leg.setAttribute('title', _tdDistFmt(legKm) + ' km from ' + prevName);
        gap.appendChild(leg);
      }
      if (gap.childNodes && gap.childNodes.length) parent.appendChild(gap);
    }
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'td-roadmap-node'
      + (slot.role === 'start' ? ' is-start' : (slot.role === 'end' ? ' is-end' : ' is-stop'))
      + (slot.filled ? '' : ' is-empty');
    var aria = slot.filled
      ? ((typeof tdI18nFmt === 'function')
          ? tdI18nFmt('designer.where.roadmap.goto', 'Actions for {name}', { name: slot.label })
          : ('Actions for ' + slot.label))
      : slot.label;
    btn.setAttribute('aria-label', aria);
    btn.setAttribute('title', aria);
    // A DIFFERENT STROKE ICON PER ROLE (user request 2026-11-18: "lets add
    // different stroke svgs and tint"): the start is a target, a waypoint is a
    // diamond, the end is the flag the end-point pill already wears — so the
    // road says what each stop IS, not just that it is a stop. Static markup
    // only: no interpolation reaches innerHTML here.
    var dot = doc.createElement('span');
    dot.className = 'td-roadmap-dot'
      + (slot.role === 'start' ? ' is-start' : (slot.role === 'end' ? ' is-end' : ' is-stop'));
    dot.setAttribute('aria-hidden', 'true');
    dot.innerHTML = slot.role === 'start' ? TD_ROADMAP_ICON_START
      : (slot.role === 'end' ? TD_ROADMAP_ICON_END : TD_ROADMAP_ICON_STOP);
    btn.appendChild(dot);
    var name = doc.createElement('span');
    name.className = 'td-roadmap-name';
    name.textContent = slot.label;
    btn.appendChild(name);
    // The node states WHO it is (icon + name) and nothing else: the leg distance
    // lives in the gap above it, so every node is the same two lines high.
    if (slot.filled) {
      btn.setAttribute('aria-haspopup', 'menu');
      btn.setAttribute('aria-expanded', 'false');
    }
    btn.addEventListener('click', function () {
      // An EMPTY slot IS the way to set that place: the pill owns the gate and
      // the picker call, so the road invokes the SAME control instead of
      // duplicating the rule.
      if (!slot.filled) {
        if (slot.target && typeof slot.target.click === 'function') {
          try { slot.target.click(); return; } catch (_) { /* fall through */ }
        }
        if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, slot.field);
        return;
      }
      // A TAP OPENS THE NODE'S ACTIONS (user request 2026-11-18: "maybe the user
      // can click and we show the options of edit, remove, or move to the left
      // or right"). The menu only CLICKS the controls the pill already owns, so
      // there is still one implementation of every action.
      if (typeof tdOpenRoadmapMenu === 'function') {
        try {
          tdOpenRoadmapMenu(canvasEl, btn, { target: slot.target, label: slot.label });
          return;
        } catch (_) { /* fall through */ }
      }
      var target = slot.target;
      if (target && typeof target.focus === 'function') { try { target.focus(); } catch (_) { /* no focus */ } }
    });
    parent.appendChild(btn);
  });
  // The cap follows the road it lives on: disabled state, name and hint are one
  // owner (tdRefreshAddStopCap), so the node can never advertise an action it
  // would refuse.
  if (typeof tdRefreshAddStopCap === 'function') {
    try { tdRefreshAddStopCap(canvasEl); } catch (_) { /* the road stands */ }
  }
};

// ── Route facts ──────────────────────────────────────────────────────────
// The chips under the road state what the path IS. Every value is read from a
// handle another surface already owns — state.ascent / state.destinations, the
// loaded route's typed waypoints (the shared POINT_TYPES icons) and the applied
// card's own cache badges — so this row can never disagree with them.
globalThis.tdRefreshRouteFacts = function tdRefreshRouteFacts(canvasEl, state, routeOverride) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var box = canvasEl.querySelector('#td-route-facts');
  if (!box) return;
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  var route = routeOverride || canvasEl._tdRoute || canvasEl._tdManualRoute || (st && st.route) || null;
  function _txt(key, fallback) {
    return (typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText(key, fallback) : fallback;
  }
  function _set(el, text, title) {
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    if (text && title && typeof el.setAttribute === 'function') el.setAttribute('title', title);
    else if (!text && typeof el.removeAttribute === 'function') el.removeAttribute('title');
  }
  // Ascent — the same number the Details and Elevation surfaces read.
  var ascent = Number(st && st.ascent);
  if (!(isFinite(ascent) && ascent > 0) && route) ascent = Number(route.ascent);
  // A round trip climbs the same profile twice (user request 2026-11-19), so
  // the chip doubles it while the elevation graphic stays one line.
  if (route && st && st.roundTrip && isFinite(ascent) && ascent > 0) ascent = ascent * 2;
  var hasAscent = isFinite(ascent) && ascent > 0;
  var elevEl = canvasEl.querySelector('#td-route-fact-ascent');
  _set(elevEl, hasAscent ? ('\u26F0\uFE0F ' + Math.round(ascent) + ' m') : '',
    hasAscent ? _txt('designer.where.facts.ascent', '{m} m ascent').replace('{m}', String(Math.round(ascent))) : '');
  // POIs — the counts are TAGGED stops on the chain plus the saved places the
  // shared 2 km rule finds beside the line. The typed loop alone answered only
  // the first half: a MANUAL start→finish route carries no typed waypoint, so
  // the chip stayed hidden even with places all around it (user report
  // 2026-11-26: "if I create a manual route … it is not able to include the POI
  // near by if detected"). `routePoisNearby` is the one rule the map pill, the
  // report and the Nearby Trails card already read.
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  var wps = (route && route.waypoints && route.waypoints.length) ? route.waypoints : [];
  // A MANUAL CHAIN PUBLISHES NO ROUTE HANDLE: its points live in the state the
  // road draws (origin → extra stops → destination), which is why this row read
  // an empty waypoint list for exactly the trips that draw their own chain
  // (user report 2026-11-26: "it is not detecting the POIs near by the
  // waypoints"). `orderedTripPoints` is the ONE resolver the map preview and
  // the route card use for that chain, so the facts row measures the same line.
  if (wps.length < 2 && RU && st && typeof RU.orderedTripPoints === 'function') {
    try {
      var chainPts = RU.orderedTripPoints(st) || [];
      if (chainPts.length >= 2) wps = chainPts;
    } catch (_) { /* keep the record's own list */ }
  }
  var counts = {};
  var order = [];
  // What the tap FRAMES — never what it seeds. Every one of these places is
  // already a row in the map panel (a saved POI from the library, or a tagged
  // waypoint of the trip), so sending them as waypoints listed each of them
  // twice: once as the user's place, once as a stop this viewer had just
  // invented (user report 2026-11-26: "we are duplicating the POI when tapping
  // here"). The chip hands over coordinates to FIT TO; the panel keeps its own
  // list.
  var focusPois = [];
  var focusSeen = {};
  // Only the SAVED places are sent to the map: they are the rows the panel
  // lists, so framing them cannot name a place the list does not show. A
  // tagged waypoint is already on the trip's own chain, and the count says so.
  var basePt = null;
  for (var bi = 0; bi < wps.length; bi++) {
    var bw = wps[bi] || {};
    if (!basePt && typeof bw.lat === 'number' && typeof bw.lon === 'number') basePt = bw;
  }
  // One focus point per PLACE: the same spring can arrive once as a tagged
  // waypoint and once as a saved POI, and two identical coordinates are one
  // frame. ~5 m, the dedupe the saved-route row uses.
  function _addFocus(p) {
    if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') return;
    var key = Math.round(p.lat * 10000) + ',' + Math.round(p.lon * 10000);
    if (focusSeen[key]) return;
    focusSeen[key] = true;
    focusPois.push({ lat: p.lat, lon: p.lon, name: String(p.name || ''), pointType: p.pointType || '' });
  }
  function _countIco(ico) {
    if (!ico) return;
    if (!counts[ico]) { counts[ico] = 0; order.push(ico); }
    counts[ico]++;
  }
  for (var wi = 0; wi < wps.length; wi++) {
    var wpIco = (RU && typeof RU.pointTypeIcon === 'function') ? RU.pointTypeIcon(wps[wi] || {}) : null;
    if (!wpIco) continue;
    _countIco(wpIco);
  }
  if (RU && typeof RU.routePoisNearby === 'function' && wps.length) {
    try {
      var hits = RU.routePoisNearby(wps) || [];
      for (var hi = 0; hi < hits.length; hi++) {
        var poi = hits[hi] && hits[hi].poi;
        if (!poi) continue;
        var poiIco = (typeof RU.pointTypeIcon === 'function' ? RU.pointTypeIcon(poi) : null) || '\uD83D\uDCCD';
        _countIco(poiIco);
        _addFocus(poi);
      }
    } catch (_) { /* no saved places — the tagged counts stand */ }
  }
  var poiText = '';
  // The same counts DRAWN with the catalog's stroke glyphs (user report
  // 2026-11-27: the fact kept the legacy emoji). `poiText` stays the plain
  // string for aria/title; `poiMarkup` is what the row paints.
  var poiMarkup = '';
  for (var oi = 0; oi < order.length; oi++) {
    poiText += order[oi] + counts[order[oi]] + ' ';
    var oIco = order[oi];
    var oKey = '';
    var oTint = '';
    if (RU && Array.isArray(RU.POINT_TYPES)) {
      for (var oti = 0; oti < RU.POINT_TYPES.length; oti++) {
        if (RU.POINT_TYPES[oti].icon === oIco) { oKey = RU.POINT_TYPES[oti].key; break; }
      }
    }
    if (RU && typeof RU.pointTypeTint === 'function' && oKey) oTint = RU.pointTypeTint(oKey);
    var oSvg = (RU && typeof RU.pointTypeSvgHtml === 'function' && oKey) ? RU.pointTypeSvgHtml(oKey, 12) : '';
    poiMarkup += '<span class="td-route-poi-item"'
      + (oTint ? ' style="color:' + oTint + '"' : '') + '>'
      + oSvg + '<span>' + counts[oIco] + '</span></span>';
  }
  poiText = poiText.trim();
  var poiEl = canvasEl.querySelector('#td-route-fact-pois');
  var nPoiTotal = 0;
  for (var pi = 0; pi < order.length; pi++) nPoiTotal += counts[order[pi]];
  // The chip says WHAT it counted and WHERE (user request 2026-11-26: "it
  // should say POIS near by") — "1 Puntos de interés" read as a broken plural
  // and left out the "near by" the radius now answers.
  var poiWord = (nPoiTotal === 1)
    ? _txt('designer.where.facts.poisNearbyOne', 'POI near by')
    : _txt('designer.where.facts.poisNearby', 'POIs near by');
  _set(poiEl, poiText ? (poiText + ' ' + poiWord) : '',
    _txt('designer.where.facts.poisNearbyTitle', 'Points of interest near by'));
  // Only the GLYPH changes: the accessible name above was just set on the
  // plain text, so painting markup here cannot change what a screen reader
  // announces.
  if (poiEl && poiText && poiMarkup) {
    poiEl.innerHTML = '<span class="td-route-poi-set">' + poiMarkup
      + '<span class="td-route-poi-word">' + poiWord + '</span></span>';
  }
  // TAPPING THE FACTS OPENS THE FULL MAP ON THEM (user request 2026-11-26): a
  // READ-ONLY viewer framed on the user's location plus the places the chip
  // just counted, so the drill-in frames exactly what was named. It is the
  // designer's own fullscreen map (tdOpenRouteInMap), not a second surface —
  // and the places ride `focusPois`, never `waypoints`, so the panel frames
  // them without inventing a stop for each (see focusPois above).
  if (poiEl && typeof poiEl.setAttribute === 'function') {
    var viewerWps = [];
    if (basePt) {
      viewerWps.push({
        lat: basePt.lat, lon: basePt.lon, type: 'origin',
        name: String(basePt.name || '') || _txt('designer.where.facts.base', 'Home base')
      });
    }
    var canOpen = !!(poiText && typeof globalThis.tdOpenRouteInMap === 'function');
    poiEl._tdPoiMap = canOpen ? { waypoints: viewerWps, focusPois: focusPois } : null;
    if (canOpen) {
      poiEl.setAttribute('role', 'button');
      poiEl.setAttribute('tabindex', '0');
      poiEl.setAttribute('aria-label', (nPoiTotal === 1)
        ? _txt('designer.where.facts.poisOpenMapOne', 'Show the nearby point of interest on the map')
        : _txt('designer.where.facts.poisOpenMap', 'Show the {n} nearby points of interest on the map')
          .replace('{n}', String(nPoiTotal)));
    } else {
      if (typeof poiEl.removeAttribute === 'function') {
        poiEl.removeAttribute('role');
        poiEl.removeAttribute('tabindex');
        poiEl.removeAttribute('aria-label');
      }
    }
    if (!poiEl._tdPoiWired && typeof poiEl.addEventListener === 'function') {
      poiEl._tdPoiWired = true;
      var openPois = function () {
        if (typeof globalThis.tdOpenRouteInMap !== 'function') return;
        var st = (typeof tdGetState === 'function') ? tdGetState() : null;
        var route = canvasEl._tdRoute || (st && st.route) || canvasEl._tdManualRoute || null;
        try { globalThis.tdOpenRouteInMap(canvasEl, route, { readOnly: true }); } catch (_) { /* stays here */ }
      };
      poiEl.addEventListener('click', openPois);
      poiEl.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        openPois();
      });
    }
  }
  // Offline state and the stop count are NOT restated here (user request
  // 2026-11-18: "combine all the elements, remove duplications"). The offline
  // control in the applied row states the cache on its own label, and the
  // applied row's waypoint counter owns the count — two copies of the same
  // fact in one column is what this row used to be.
  // Directions are NOT a fact of this row (user request): the route bar's ⋯
  // menu states them once ("Directions calculated · N steps") and that same
  // row opens the sheet, so no third control is unhidden from here.
  // Keep the facts row visible for ascent/POIs, travel time, or the applied
  // route's explicit change control.
  var timeEl = canvasEl.querySelector('#td-route-time');
  var applied = canvasEl.querySelector('#td-route-applied');
  var any = [elevEl, poiEl, timeEl].some(function (el) {
    return !!(el && !el.hidden);
  });
  if (!any && applied && applied.hidden === false) any = true;
  box.hidden = !any;
};

// ── Step-by-step sheet ───────────────────────────────────────────────────
// The road's Directions action opens the SAME step list the Saved Routes modal
// shows (RouteUiHelpers.routeStepsHtml strips tags and escapes every
// instruction at that boundary), anchored as a bottom sheet like the node menu.
var _tdDirsEl = null;
var _tdDirsReturnFocus = null;
function _tdDirsClose() {
  if (!_tdDirsEl) return;
  _tdDirsEl.hidden = true;
  var back = _tdDirsReturnFocus;
  _tdDirsReturnFocus = null;
  if (back && typeof back.focus === 'function') { try { back.focus(); } catch (_) { /* no focus */ } }
}
globalThis.tdCloseRouteDirections = _tdDirsClose;
globalThis.tdOpenRouteDirections = function tdOpenRouteDirections(canvasEl) {
  var route = canvasEl && canvasEl._tdRoute;
  if (!route) {
    try {
      var _st = (typeof tdGetState === 'function') ? tdGetState() : null;
      if (_st && _st.route) route = _st.route;
    } catch (_) { /* ignore */ }
  }
  if (!route) {
    try {
      var _rid = canvasEl && canvasEl._tdSelectedRouteId;
      var _routes = (typeof tdGetSavedRoutes === 'function') ? tdGetSavedRoutes() : null;
      if (_rid && Array.isArray(_routes)) {
        for (var _ri = 0; _ri < _routes.length; _ri++) {
          if (_routes[_ri] && String(_routes[_ri].id) === String(_rid)) { route = _routes[_ri]; break; }
        }
      }
    } catch (_) { /* ignore */ }
  }
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (!route || !RU || typeof RU.routeStepsHtml !== 'function') return;
  var html = RU.routeStepsHtml(route, { prefix: 'td-route-dirs-step' });
  if (!html) return;
  var doc = (typeof document !== 'undefined') ? document : null;
  if (!doc || typeof doc.createElement !== 'function' || !doc.body) return;
  if (!_tdDirsEl || !_tdDirsEl.parentNode) {
    var el = doc.createElement('div');
    el.className = 'td-route-dirs';
    el.id = 'td-route-dirs-sheet';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    var head = doc.createElement('div');
    head.className = 'td-route-dirs-head';
    var title = doc.createElement('h2');
    title.className = 'td-route-dirs-title';
    title.textContent = (typeof tdI18nText === 'function')
      ? tdI18nText('designer.where.dirsTitle', 'Step by step') : 'Step by step';
    var close = doc.createElement('button');
    close.type = 'button';
    close.className = 'td-route-dirs-close';
    close.textContent = '\u2715';
    close.setAttribute('aria-label', (typeof tdI18nText === 'function')
      ? tdI18nText('designer.where.dirsClose', 'Close directions') : 'Close directions');
    close.addEventListener('click', _tdDirsClose);
    head.appendChild(title);
    head.appendChild(close);
    var body = doc.createElement('div');
    body.className = 'td-route-dirs-body';
    el.appendChild(head);
    el.appendChild(body);
    doc.body.appendChild(el);
    _tdDirsEl = el;
  }
  var bodyEl = (typeof _tdDirsEl.querySelector === 'function')
    ? _tdDirsEl.querySelector('.td-route-dirs-body') : null;
  // Reviewed output boundary: the shared renderer escapes every instruction and
  // strips tags before it returns, so this innerHTML never carries provider markup.
  if (bodyEl) bodyEl.innerHTML = html;
  _tdDirsEl.hidden = false;
  _tdDirsReturnFocus = doc.activeElement || null;
  var btn = (typeof _tdDirsEl.querySelector === 'function')
    ? _tdDirsEl.querySelector('.td-route-dirs-close') : null;
  if (btn && typeof btn.focus === 'function') { try { btn.focus(); } catch (_) { /* no focus */ } }
};
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('keydown', function (ev) {
    if (!_tdDirsEl || _tdDirsEl.hidden) return;
    if (ev && ev.key === 'Escape') {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      _tdDirsClose();
    }
  });
}

// Each STOP row states how far it is from the start (user request 2026-11-18).
// The chain's filled pills are the same list the roadmap numbers, so a stop's
// figure here and its node's place there cannot disagree; when the pill list and
// the measured points cannot be aligned, the row states nothing rather than a
// number attached to the wrong place.
globalThis.tdRenderStopDistances = function tdRenderStopDistances(canvasEl, kmByPoint) {
  var stopsHost = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-extra-dests') : null;
  if (!stopsHost || typeof stopsHost.querySelectorAll !== 'function') return;
  var stops = stopsHost.querySelectorAll('.td-location-pill');
  var chain = [];
  var origin = canvasEl.querySelector('#td-pill-origin');
  if (origin) chain.push(origin);
  for (var c = 0; c < stops.length; c++) chain.push(stops[c]);
  var dest = canvasEl.querySelector('#td-pill-dest');
  if (dest) chain.push(dest);
  var steps = (typeof tdRoadmapSteps === 'function') ? tdRoadmapSteps(chain) : [];
  var aligned = !!kmByPoint && steps.length === kmByPoint.length;
  var startLabel = steps.length ? steps[0].label : '';
  for (var i = 0; i < stops.length; i++) {
    var pill = stops[i];
    var el = (pill && typeof pill.querySelector === 'function')
      ? pill.querySelector('[data-bind="td-stop-dist"]') : null;
    if (!el) continue;
    var km = 0;
    if (aligned) {
      for (var j = 0; j < steps.length; j++) {
        if (steps[j].target === pill) { km = Number(kmByPoint[j]) || 0; break; }
      }
    }
    if (km > 0) {
      el.hidden = false;
      el.textContent = _tdDistFmt(km) + ' km';
      el.setAttribute('title', _tdDistFmt(km) + ' km from ' + startLabel);
    } else {
      el.hidden = true;
      el.textContent = '';
      el.removeAttribute('title');
    }
  }
};

/** Write the strip's total with its NUMBER in its own element (user request
 *  2026-11-28: "highlight the number" in "4 km en total").
 *
 *  The sentence stays the DICTIONARY's: only the `{km}` placeholder is split
 *  out, so the number can carry its own weight without a second, per-language
 *  copy of the words around it (and a translator still owns word order). Built
 *  as nodes rather than innerHTML — the template is app-owned, but a formatter's
 *  output must never be parsed as markup. A harness/host without a real DOM
 *  falls back to the plain sentence, which is also what assistive tech reads:
 *  the span carries `aria-atomic`, so the wrapped number does not change what
 *  is announced. */
function _tdWriteDistTotal(el, template, kmText) {
  if (!el) return;
  var tpl = String(template == null ? '' : template);
  var km = String(kmText == null ? '' : kmText);
  var doc = el.ownerDocument || ((typeof document !== 'undefined') ? document : null);
  var at = tpl.indexOf('{km}');
  if (at === -1 || !doc || typeof el.appendChild !== 'function'
      || typeof doc.createElement !== 'function' || typeof doc.createTextNode !== 'function') {
    el.textContent = tpl.split('{km}').join(km);
    return;
  }
  var before = tpl.slice(0, at);
  var after = tpl.slice(at + 4);
  // Clear through the DOM, not only `textContent = ''`: the next render must
  // replace the previous sentence, and dropping the old nodes is what makes
  // that true for a host that keeps children alongside their text.
  if (typeof el.removeChild === 'function') {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
  el.textContent = '';
  if (before) el.appendChild(doc.createTextNode(before));
  var num = doc.createElement('span');
  num.className = 'td-route-dist-num';
  num.textContent = km;
  el.appendChild(num);
  if (after) el.appendChild(doc.createTextNode(after));
}

globalThis.tdRefreshRouteDistance = function tdRefreshRouteDistance(canvasEl, state) {
  // The pills ARE the roadmap's input, so the pass that redraws them redraws
  // the road — no second listener, and no state of its own.
  if (typeof tdRenderRouteRoadmap === 'function') {
    try { tdRenderRouteRoadmap(canvasEl); } catch (_) { /* the pills stand */ }
  }
  if (!canvasEl || typeof canvasEl.querySelector !== 'function' || !state) return;
  var strip = canvasEl.querySelector('#td-route-dist');
  if (!strip) return;
  var conn = canvasEl.querySelector('.td-route-conn');
  function _tdSetRouteTimeDisplay(root, text, opts) {
    var el = root && typeof root.querySelector === 'function'
      ? root.querySelector('#td-route-time') : null;
    if (!el) return;
    var txt = text == null ? '' : String(text).trim();
    var show = !!(txt && txt !== '\u2014');
    var val = (el && typeof el.querySelector === 'function')
      ? (el.querySelector('.td-route-time-val') || el.querySelector('[data-bind="td-route-time-val"]'))
      : null;
    var lbl = (el && typeof el.querySelector === 'function')
      ? (el.querySelector('.td-route-time-lbl') || el.querySelector('[data-bind="td-route-time-lbl"]'))
      : null;
    if (val) val.textContent = show ? txt : '';
    else if (lbl) { /* keep structure */ }
    else el.textContent = show ? txt : '';
    el.hidden = !show;
    if (!show) {
      if (lbl) lbl.textContent = '';
      if (typeof el.removeAttribute === 'function') {
        el.removeAttribute('title');
        el.removeAttribute('aria-label');
      }
      return;
    }
    var estimated = !!(opts && opts.estimated) || txt.indexOf('\u2248') === 0;
    var labelKey = estimated ? 'designer.where.facts.timeEstimated' : 'designer.where.facts.time';
    var labelFallback = estimated ? 'Estimated travel time' : 'Travel time';
    var shortKey = estimated ? 'designer.where.facts.timeEstimatedShort' : 'designer.where.facts.timeShort';
    var shortFallback = estimated ? 'Est. time' : 'Time';
    var label = (typeof tdResolveBadgeText === 'function')
      ? tdResolveBadgeText(labelKey, labelFallback)
      : labelFallback;
    var shortLabel = (typeof tdResolveBadgeText === 'function')
      ? tdResolveBadgeText(shortKey, shortFallback)
      : shortFallback;
    if (lbl) lbl.textContent = shortLabel;
    var full = label + ': ' + txt;
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('title', full);
      el.setAttribute('aria-label', full);
    }
  }
  // ONE writer for the estimate beside the distance it belongs to: the number
  // and the time that needs it are two halves of one fact, so both come from
  // this pass and neither can outlive the other.
  function _tdWriteRouteTime(root, km) {
    var txt = '';
    try {
      if (km > 0 && typeof tdEstimatedRouteTimeText === 'function') {
        txt = tdEstimatedRouteTimeText({ distance: km });
      }
    } catch (_) { txt = ''; }
    if (txt && txt.indexOf('\u2248 ') !== 0) txt = '\u2248 ' + txt;
    _tdSetRouteTimeDisplay(root, txt, { estimated: true });
  }
  globalThis.tdSetRouteTimeDisplay = _tdSetRouteTimeDisplay;
  function _hideConn() {
    // Nothing measured: the stop rows must not keep a stale figure.
    if (typeof tdRenderStopDistances === 'function') {
      try { tdRenderStopDistances(canvasEl, null); } catch (_) { /* best-effort */ }
    }
    _tdWriteRouteTime(canvasEl, 0);
    strip.hidden = true;
    if (conn) { conn.hidden = true; conn.setAttribute('aria-hidden', 'true'); }
  }
  var totalEl = canvasEl.querySelector('[data-bind="td-route-dist-total"]');
  var legsEl = canvasEl.querySelector('[data-bind="td-route-dist-legs"]');
  if (!totalEl) { _hideConn(); return; }

  // Route-ordered points with known coordinates — from the SHARED resolver
  // (RouteUiHelpers.orderedTripPoints) so this strip and the Trip Map Preview
  // card measure and draw the same chain. It is a static import, so there is
  // no "bridge absent" fallback to keep in sync.
  var pts = orderedTripPoints(state);

  // PLANNED fallback (user report: picking a suggestion left the chain with no
  // distance). A suggestion names its destination, so until the placement seam
  // resolves coordinates there is nothing to MEASURE — but the trip does carry
  // a planned distance (the Details value the chip also set). When the chain
  // has two or more SELECTED points, state that planned figure and label it as
  // planned: a measured total always wins below, so this never overrides a
  // straight-line reading of a placeable chain.
  var _plannedKm = (typeof state.distance === 'number' && isFinite(state.distance) && state.distance > 0)
    ? state.distance : 0;
  var _chainPoints = 0;
  try {
    var _originSet = (typeof tdOriginLabel === 'function') ? !!tdOriginLabel(state) : !!state.origin;
    if (_originSet) _chainPoints++;
    if (state.destinations && state.destinations.length) _chainPoints += state.destinations.length;
    if (state.destination || typeof state.destinationLat === 'number') _chainPoints++;
  } catch (_) { _chainPoints = 0; }
  var _showPlanned = function () {
    if (_chainPoints < 2 || !_plannedKm) return false;
    var _roundPlanned = !!(state && state.roundTrip);
    // The strip prints the trip's distance as the ONE resolver reads it: a
    // planned figure is one-way, and the shape adds the way back. Printing
    // `state.distance` raw left a round trip labelled "round trip" at the
    // one-way 26 km (user report 2026-11-18).
    var _plannedTotal = _plannedKm;
    try {
      if (typeof tdTripDistanceLabel === 'function' && typeof tdTripDistanceLabel.km === 'function') {
        var _shapeKm = Number(tdTripDistanceLabel.km(state));
        if (isFinite(_shapeKm) && _shapeKm > 0) _plannedTotal = _shapeKm;
      }
    } catch (_) { _plannedTotal = _plannedKm; }
    var _plannedTpl = tdResolveBadgeText(
      _roundPlanned ? 'designer.where.distPlannedRoundTrip' : 'designer.where.distPlanned',
      _roundPlanned ? '≈ {km} km planned round trip' : '≈ {km} km planned');
    var _plannedKmText = _tdDistFmt(_plannedTotal);
    var _plannedText = _plannedTpl.replace('{km}', _plannedKmText);
    _tdWriteDistTotal(totalEl, _plannedTpl, _plannedKmText);
    // Prefer applied route duration when available; otherwise estimate from planned total.
    var _plannedRouteTimeSet = false;
    try {
      var _pRoute = canvasEl._tdRoute || canvasEl._tdManualRoute || null;
      if (_pRoute && typeof tdRouteDurationText === 'function') {
        var _pDur = tdRouteDurationText(_pRoute);
        var _pEst = false;
        if (!_pDur || _pDur === '\u2014') {
          _pDur = (typeof tdEstimatedRouteTimeText === 'function') ? tdEstimatedRouteTimeText(_pRoute) : '';
          _pEst = !!_pDur;
        }
        if (_pDur) {
          if ((_pEst || _pRoute.manual) && _pDur.indexOf('\u2248 ') !== 0) _pDur = '\u2248 ' + _pDur;
          _tdSetRouteTimeDisplay(canvasEl, _pDur, { estimated: !!(_pEst || (_pRoute && _pRoute.manual)) });
          _plannedRouteTimeSet = true;
        }
      }
    } catch (_) { _plannedRouteTimeSet = false; }
    if (!_plannedRouteTimeSet) _tdWriteRouteTime(canvasEl, _plannedTotal);
    if (legsEl) legsEl.textContent = '';
    strip.hidden = false;
    if (conn) { conn.hidden = false; conn.removeAttribute('aria-hidden'); }
    // The straight-line marker describes a MEASURED estimate, so it is not
    // shown over a planned figure — the line's own title says what this is.
    var _estPlanned = canvasEl.querySelector('#td-route-dist-est');
    if (_estPlanned) _estPlanned.hidden = true;
    strip.title = tdResolveBadgeText('designer.where.distPlannedHint',
      'Planned distance — these points have no coordinates to measure yet');
    if (strip.setAttribute) strip.setAttribute('aria-label', strip.title + ' — ' + _plannedText);
    return true;
  };

  if (pts.length < 2) { if (!_showPlanned()) _hideConn(); return; }

  // The route APPLIED to this trip (loaded from the library or a calculation)
  // is the one source of its own length; the chain only locates the stops on
  // it. `linePath` is null for a plain manual chain, which keeps the chord
  // measurement below exactly as it was.
  var appliedRoute = canvasEl._tdRoute || canvasEl._tdManualRoute || (state && state.route) || null;
  var linePath = _tdRoutePathKm(appliedRoute);
  var appliedKm = (appliedRoute && typeof appliedRoute.distance === 'number'
    && isFinite(appliedRoute.distance) && appliedRoute.distance > 0) ? appliedRoute.distance : 0;
  var measuredRoute = !!(linePath || appliedKm > 0);
  var legs = [];
  var legEnds = [];
  var prev = pts[0];
  var prevLineKm = linePath ? _tdRouteKmAt(linePath, prev) : null;
  for (var pi = 1; pi < pts.length; pi++) {
    var km = tdComputeHaversineDistance(prev.lat, prev.lon, pts[pi].lat, pts[pi].lon);
    var nextLineKm = linePath ? _tdRouteKmAt(linePath, pts[pi]) : null;
    if (linePath && prevLineKm != null && nextLineKm != null && nextLineKm >= prevLineKm) {
      km = nextLineKm - prevLineKm;
    }
    if (km < 0.05) continue; // duplicate/zero-length pick — skip the gap
    legs.push(km);
    legEnds.push(pi);
    prev = pts[pi];
    prevLineKm = nextLineKm;
  }
  if (!legs.length) { if (!_showPlanned()) _hideConn(); return; }
  var total = 0;
  for (var li = 0; li < legs.length; li++) total += legs[li];
  // A record with a measured distance but no stored line: its own figure still
  // outranks a chord sum between the stops.
  if (!linePath && appliedKm > 0) total = appliedKm;
  // Every node after the first now states the leg that reaches it.
  var _byPoint = (typeof tdLegByPoint === 'function') ? tdLegByPoint(pts.length, legs, legEnds) : null;
  var _fromStart = (typeof tdDistanceByPoint === 'function')
    ? tdDistanceByPoint(pts.length, legs, legEnds) : null;
  if (typeof tdRenderRouteRoadmap === 'function') {
    try { tdRenderRouteRoadmap(canvasEl, _byPoint); } catch (_) { /* the labels are additive */ }
  }
  if (typeof tdRenderStopDistances === 'function') {
    try { tdRenderStopDistances(canvasEl, _fromStart); } catch (_) { /* additive too */ }
  }

  strip.hidden = false;
  if (conn) { conn.hidden = false; conn.removeAttribute('aria-hidden'); }
  var roundTrip = !!(state && state.roundTrip);
  var displayTotal = total;
  if (roundTrip) {
    if (measuredRoute) {
      // A MEASURED route is the same line travelled back, so the way home adds
      // the route's own length, not the straight hop between the last stop and
      // the start (user request 2026-11-19: "we just doubled the estimation
      // time and distance, and elevation etc.. but the route is still the
      // same"). The line itself is untouched.
      displayTotal = total * 2;
    } else {
      // Manual straight-line chain: return to start adds the start↔last-point leg.
      // If only start+destination exist this is 2x; with stops it closes the loop.
      var lastPt = pts[pts.length - 1];
      var backKm = tdComputeHaversineDistance(lastPt.lat, lastPt.lon, pts[0].lat, pts[0].lon);
      if (isFinite(backKm) && backKm >= 0.05) displayTotal += backKm;
    }
  }
  var totalKey = roundTrip
    ? (measuredRoute ? 'designer.where.distTotalMeasuredRoundTrip' : 'designer.where.distTotalRoundTrip')
    : (measuredRoute ? 'designer.where.distTotalMeasured' : 'designer.where.distTotal');
  var totalFallback = roundTrip
    ? (measuredRoute ? '{km} km round trip' : '≈ {km} km round trip')
    : (measuredRoute ? '{km} km total' : '≈ {km} km total');
  var totalTpl = tdResolveBadgeText(totalKey, totalFallback);
  var totalKmText = _tdDistFmt(displayTotal);
  var totalText = totalTpl.replace('{km}', totalKmText);
  _tdWriteDistTotal(totalEl, totalTpl, totalKmText);
  // Prefer the applied route's own duration (single source of truth for travel
  // time) over a straight-line/planned estimate when the route is known.
  var routeTimeSet = false;
  try {
    var route = canvasEl._tdRoute || canvasEl._tdManualRoute || null;
    // Round trip doubles the TIME the same way it doubles the distance: the
    // same line is covered twice, so a recorded duration and a derived
    // estimate both scale by two — one pace model, no re-routing.
    var shownRoute = route;
    if (route && roundTrip) {
      shownRoute = Object.assign({}, route);
      if (typeof shownRoute.distance === 'number') shownRoute.distance = displayTotal;
      if (typeof shownRoute.duration === 'number') shownRoute.duration = shownRoute.duration * 2;
      if (typeof shownRoute.ascent === 'number') shownRoute.ascent = shownRoute.ascent * 2;
    }
    if (shownRoute && typeof tdRouteDurationText === 'function') {
      var rDur = tdRouteDurationText(shownRoute);
      var rEst = false;
      if (!rDur || rDur === '\u2014') {
        rDur = (typeof tdEstimatedRouteTimeText === 'function') ? tdEstimatedRouteTimeText(shownRoute) : '';
        rEst = !!rDur;
      }
      if (rDur) {
        if ((rEst || shownRoute.manual) && rDur.indexOf('\u2248 ') !== 0) rDur = '\u2248 ' + rDur;
        _tdSetRouteTimeDisplay(canvasEl, rDur, { estimated: !!(rEst || (shownRoute && shownRoute.manual)) });
        routeTimeSet = true;
      }
    }
  } catch (_) { routeTimeSet = false; }
  if (!routeTimeSet) _tdWriteRouteTime(canvasEl, displayTotal);
  // The connector caption states the TOTAL; the leg breakdown is the sr-only
  // line inside it (and the tooltip), so extra stops widen the fact without
  // turning the connector into a wall of numbers.
  var legsText = legs.length > 1 ? legs.map(_tdDistFmt).join(' + ') + ' km' : '';
  if (roundTrip) legsText = (legsText ? legsText + ' + ' : '') + '↺';
  if (legsEl) legsEl.textContent = legsText;
  // Straight-line estimate indicator: shown unless a correctly calculated route
  // exists and the routing plugin/capability is enabled.
  var estEl = canvasEl.querySelector('#td-route-dist-est');
  if (estEl) {
    // Measured along the loaded route? Then it is a real distance, not a
    // straight-line estimate — the caption says so and comes off screen.
    var showEstimated = !measuredRoute;
    try {
      if (showEstimated) {
        var route = canvasEl._tdRoute || null;
        var calc = false;
        var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
        if (route && RU && typeof RU.routeStatsSource === 'function') {
          calc = RU.routeStatsSource(route) === 'calculated';
        } else if (route && RU && typeof RU.hasRouteLineGeometry === 'function') {
          calc = !!RU.hasRouteLineGeometry(route);
        } else if (route) {
          var rf = route.route_features || route.routeFeatures || null;
          var coords = rf && (rf.geometry || rf.coords || rf.coordinates || (rf.line && rf.line.coordinates));
          calc = (Array.isArray(coords) && coords.length >= 2) || (typeof route.gpx === 'string' && route.gpx.length > 0);
        }
        var routingReady = false;
        var rtr = (typeof window !== 'undefined' && window.MapRouter) || null;
        if (rtr && typeof rtr.hasKey === 'function') routingReady = !!rtr.hasKey();
        else {
          var stApi = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
          routingReady = !!(stApi.openrouteservice && stApi.openrouteservice.configured);
        }
        if (calc && routingReady) showEstimated = false;
      }
    } catch (_) { /* keep estimated visible on uncertainty */ }
    estEl.hidden = !showEstimated;
  }
  var hint = measuredRoute
    ? tdResolveBadgeText('designer.where.distHintMeasured', 'Distance along the loaded route')
    : tdResolveBadgeText('designer.where.distHint', 'Straight-line distance between your selected points');
  if (roundTrip) hint += ' · ' + tdResolveBadgeText('designer.where.shape.roundTripHint', 'returns to start');
  strip.title = hint;
  if (strip.setAttribute) {
    strip.setAttribute('aria-label', hint + ' — ' + totalText
      + (legsText ? ' (' + legsText + ')' : ''));
  }
};

globalThis.tdSyncRouteShapeUi = function tdSyncRouteShapeUi(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var st = state || (typeof tdGetState === 'function' ? tdGetState() : null);
  var hasDest = !!(st && (st.destination || typeof st.destinationLat === 'number'));
  // Round trip requires at least one destination/turnaround point.
  if (st && !hasDest && st.roundTrip) st.roundTrip = false;
  var round = !!(st && st.roundTrip && hasDest);
  var shape = canvasEl.querySelector('#td-route-shape');
  if (shape) shape.hidden = !hasDest;
  var one = canvasEl.querySelector('#td-route-shape-oneway');
  var rt = canvasEl.querySelector('#td-route-shape-roundtrip');
  if (one) {
    one.classList.toggle('is-active', !round);
    one.setAttribute('aria-checked', round ? 'false' : 'true');
  }
  if (rt) {
    rt.classList.toggle('is-active', round);
    rt.setAttribute('aria-checked', round ? 'true' : 'false');
  }
  var hint = canvasEl.querySelector('#td-route-shape-hint');
  if (hint) hint.hidden = !round;
  var destText = canvasEl.querySelector('#td-pill-dest-text');
  if (destText && st) {
    if (!hasDest) {
      destText.textContent = tdResolveBadgeText(
        'designer.where.dest.empty',
        'Add end point'
      );
      destText.setAttribute('data-i18n', 'designer.where.dest.empty');
    } else if (round) {
      // Keep filled label as-is; only empty placeholder differs when round.
      // (Filled destination text shows the actual place name.)
    }
  }
  var destPill = canvasEl.querySelector('#td-pill-dest');
  if (destPill) {
    destPill.setAttribute('aria-label', tdResolveBadgeText(
      round ? 'designer.where.destPillAriaRoundTrip' : 'designer.where.destPillAria',
      round ? 'Set turnaround point' : 'Set end point'
    ));
  }
};

globalThis.tdWireLocationPills = function tdWireLocationPills(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();

  // Origin pill: tap to open picker.
  var originPill = canvasEl.querySelector('#td-pill-origin');
  if (originPill) {
    originPill.setAttribute('aria-label', tdResolveBadgeText('designer.where.origin.aria', 'Set origin location'));
    originPill.addEventListener('click', function () {
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'origin');
    });
    originPill.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'origin');
      }
    });
  }

  // Pencil edit affordance on the FILLED origin pill (mockup pattern):
  // taps open the same origin picker. It is aria-hidden + tabindex=-1
  // (mouse/touch-only hint — the pill is the keyboard control), so only
  // the click path is wired. stopPropagation so the pill's own click
  // handler (which would also open the picker) doesn't double-fire.
  var originEdit = canvasEl.querySelector('#td-pill-origin-edit');
  if (originEdit) {
    originEdit.setAttribute('aria-label', tdResolveBadgeText('designer.where.origin.edit', 'Edit starting point'));
    originEdit.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'origin');
    });
  }

  // Start-point clear (user request): ✕ on a filled pill removes the start
  // point through the shared confirmation, which names the cascade it causes
  // (end point + stops). Same mouse/touch-only convention as the pencil —
  // hidden until filled, stopPropagation so the pill's open-picker click
  // doesn't also fire.
  var originClear = canvasEl.querySelector('#td-pill-origin-clear');
  if (originClear) {
    originClear.setAttribute('aria-label', tdResolveBadgeText('designer.where.origin.clear', 'Clear start point'));
    originClear.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      tdRequestClearStartPoint(canvasEl);
    });
  }

  // Destination pill pencil: same edit affordance as the origin pill —
  // hidden until the pill holds a value, then right-aligned. Also
  // aria-hidden + tabindex=-1 (mouse/touch-only hint; the pill is the
  // keyboard control), so only the click path is wired, with
  // stopPropagation so the pill's own click doesn't double-open.
  var destEdit = canvasEl.querySelector('#td-pill-dest-edit');
  if (destEdit) {
    destEdit.setAttribute('aria-label', tdResolveBadgeText('designer.where.dest.edit', 'Edit destination'));
    destEdit.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
    });
  }

  // Destination pill clear (user request): ✕ on a filled pill removes the
  // end point. Same mouse/touch-only convention as the pencil — hidden
  // until filled, stopPropagation so the pill's open-picker click doesn't
  // fire. Clearing resets the field + coords and re-renders the pills, the
  // Conditions Preview (its location dropdown self-heals the selection),
  // and the completion state.
  var destClear = canvasEl.querySelector('#td-pill-dest-clear');
  if (destClear) {
    destClear.setAttribute('aria-label', tdResolveBadgeText('designer.where.dest.clear', 'Clear end point'));
    destClear.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      var st = tdGetState();
      if (st) {
        st.destination = '';
        st.destinationName = '';
        st.destinationLat = null;
        st.destinationLon = null;
      }
      // The destination anchors the whole chain: with no end point the
      // intermediate stops describe a route that no longer exists, so they
      // go with it (user request) — otherwise orphaned waypoints kept
      // counting toward the route and the stop cap.
      if (typeof tdClearExtraStops === 'function') tdClearExtraStops(canvasEl);
      // A chain edit must not leave a DERIVED route behind — the same rule
      // tdSetField applies on every point write. Without this, the cleared
      // trip kept its calculated line: the map card went on drawing it, the
      // WHERE pair offered "Save to My Routes" for a route with no end point,
      // and the Offline & freshness card measured that stale route's area.
      // Library routes (an id) are untouched by design — they are the trip's
      // chosen route with their own Remove affordance.
      if (typeof tdInvalidateInlineRoute === 'function') tdInvalidateInlineRoute(canvasEl);
      if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, st);
      if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(canvasEl, st);
      if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
      if (typeof globalShowToast === 'function') {
        globalShowToast(tdResolveBadgeText('designer.where.dest.cleared', 'End point cleared'), 'info');
      }
    });
  }

  // Destination pill: tap to open picker. The ✕ clear button sits inside
  // the pill — clicks on it must not bubble into the open-picker handler
  // (the clear handler above already stopPropagation'd, but guard the
  // closest() check for belt-and-suspenders like the extra-stop pills).
  var destPill = canvasEl.querySelector('#td-pill-dest');
  if (destPill) {
    // The accessible name + disabled state are owned by tdRefreshWhereGates
    // (it runs at the end of tdRenderLocationPills, below the initial render).
    destPill.addEventListener('click', function (ev) {
      if (_tdDestPillGated(destPill)) return;
      if (ev && ev.target && typeof ev.target.closest === 'function'
        && ev.target.closest('.td-pill-clear')) return;
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
    });
    destPill.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (_tdDestPillGated(destPill)) return;
        if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
      }
    });
  }

  // Trip shape (one-way / round-trip): shown only when a destination exists.
  var _applyRouteShape = function _applyRouteShape(isRound) {
    var st = tdGetState();
    if (!st) return;
    var hasDest = !!(st.destination || typeof st.destinationLat === 'number');
    if (!hasDest) {
      st.roundTrip = false;
    } else {
      st.roundTrip = !!isRound;
    }
    // The SHAPE is not a chain edit (user request 2026-11-19): a round trip is
    // the same route travelled back, so the applied line (and its saved
    // identity) survives the toggle. Only the numbers double.
    if (typeof tdSyncRouteShapeUi === 'function') {
      try { tdSyncRouteShapeUi(canvasEl, st); } catch (_) {}
    }
    if (typeof tdRefreshRouteDistance === 'function') {
      try { tdRefreshRouteDistance(canvasEl, st); } catch (_) {}
    }
    if (typeof tdRefreshRouteFacts === 'function') {
      try { tdRefreshRouteFacts(canvasEl, st); } catch (_) {}
    }
    if (typeof tdRefreshRouteDetailsCard === 'function') {
      var _shapeRoute = canvasEl._tdRoute || canvasEl._tdManualRoute || null;
      if (_shapeRoute) {
        try { tdRefreshRouteDetailsCard(canvasEl, _shapeRoute); } catch (_) {}
      }
    }
    if (typeof tdRefreshRouteActions === 'function') {
      try { tdRefreshRouteActions(canvasEl, st); } catch (_) {}
    }
    if (typeof tdRefreshCompletion === 'function') {
      try { tdRefreshCompletion(canvasEl, st); } catch (_) {}
    }
    if (typeof tdScheduleInspectorRefresh === 'function') {
      try { tdScheduleInspectorRefresh(canvasEl); } catch (_) {}
    }
    // Update section peek (Where) to reflect round-trip indicator.
    if (typeof tdRefreshSectionPeeks === 'function') {
      try { tdRefreshSectionPeeks(canvasEl, st); } catch (_) {}
    }
    if (typeof tdSaveDraft === 'function') {
      try { tdSaveDraft(st, 'roundTrip', st.roundTrip); } catch (_) {}
    }
  };
  var shapeOne = canvasEl.querySelector('#td-route-shape-oneway');
  var shapeRt = canvasEl.querySelector('#td-route-shape-roundtrip');
  if (shapeOne) {
    shapeOne.addEventListener('click', function () { _applyRouteShape(false); });
  }
  if (shapeRt) {
    shapeRt.addEventListener('click', function () { _applyRouteShape(true); });
  }

  // Render initial state from any pre-populated values.
  tdRenderLocationPills(canvasEl, tdGetState());
};

globalThis._tdBuildLocationPickerHtml = function _tdBuildLocationPickerHtml(field) {
  if (typeof window === 'undefined' || typeof window.globalGetSetLocationPickerHtml !== 'function') {
    // Component not loaded (isolated tests / early boot) — bare fallback.
    return '<div class="sl-root td-loc-root"><div class="sl-root-inner"></div></div>';
  }
  var isOrigin = field === 'origin';
  var isDest = field === 'destination';
  var title = isOrigin
    ? tdResolveBadgeText('designer.picker.origin.title', 'Set start point')
    : (isDest
      ? tdResolveBadgeText('designer.picker.dest.title', 'Set end point')
      : tdResolveBadgeText('designer.picker.stop.title', 'Set stop'));
  var icon = isOrigin ? '📍' : (isDest ? '🏁' : '🛤️');
  var sub = isOrigin
    ? tdResolveBadgeText('designer.picker.origin.sub', 'Where does your trip begin? Search, use your current location, or pick on the map.')
    : (isDest
      ? tdResolveBadgeText('designer.picker.dest.sub', 'Where are you headed? Search, use your current location, or pick on the map.')
      : tdResolveBadgeText('designer.picker.stop.sub', 'Add a stop along the way. Search, use your current location, or pick on the map.'));
  // Custom header: component header chrome + a close affordance (Escape also
  // closes the drawer). The old "← Pick Location" header is removed.
  var headerHtml =
    '<div class="sl-header">' +
      '<div class="sl-icon">' + icon + '</div>' +
      '<div style="flex:1;min-width:0">' +
        '<div class="sl-title">' + title + '</div>' +
        '<div class="sl-sub">' + sub + '</div>' +
      '</div>' +
      '<button type="button" class="td-loc-close" id="td-loc-close" aria-label="' + tdResolveBadgeText('designer.picker.close.aria', 'Close picker') + '" title="' + tdResolveBadgeText('designer.picker.close.title', 'Close') + '">✕</button>' +
    '</div>';
  return window.globalGetSetLocationPickerHtml({
    prefix: 'td-loc',
    title: title,
    sub: sub,
    icon: icon,
    hasLocation: false,
    mapEnabled: typeof tdIsPluginEnabled === 'function' ? tdIsPluginEnabled('map') : undefined,
    startInEdit: true,
    applyLabel: isOrigin
      ? tdResolveBadgeText('designer.picker.origin.apply', 'Set as start')
      : (isDest
        ? tdResolveBadgeText('designer.picker.dest.apply', 'Set as destination')
        : tdResolveBadgeText('designer.picker.stop.apply', 'Set stop')),
    applyVariant: (isOrigin || isDest) ? 'success' : '',
    hint: tdResolveBadgeText('designer.picker.hint', 'Type a place name or coordinates. Tap 📍 to use your current location.'),
    rootClass: 'sl-root td-loc-root',
    headerHtml: headerHtml
  });
};

/**
 * The SetLocationPicker's init opts for a trip field — its own clear-confirm
 * copy for the START POINT.
 *
 * The component's default clear dialog says "Your home base will be removed",
 * which is the right sentence for the Preferences home base and the wrong one
 * for a trip's start point, and it says nothing about the cascade (user
 * request: the confirm must mention that the end point and the stops go too).
 * The picker's documented contract is that the CALLER composes the copy, so the
 * override lives here, per field — every other caller keeps the default.
 */
function _tdLocationPickerOpts(target, base) {
  var opts = base || {};
  if (target !== 'origin') return opts;
  opts.clearTitle = tdResolveBadgeText('designer.where.origin.clearTitle', 'Remove the start point?');
  opts.clearMessage = tdResolveBadgeText('designer.where.origin.clearMessage',
    'The end point and every stop are discarded with it, along with any route you calculated.');
  opts.clearConfirmLabel = tdResolveBadgeText('designer.where.origin.clearConfirm', 'Remove start point');
  return opts;
}

globalThis._tdInitLocationPicker = function _tdInitLocationPicker(canvasEl, field) {
  if (typeof window === 'undefined' || typeof window.globalInitSetLocationPicker !== 'function') return;
  var existing = _tdFieldHome(field || _tdPickerField || 'origin');
  var pickerTarget = field || _tdPickerField || 'origin';
  var api = window.globalInitSetLocationPicker('td-loc', {
    onApply: function (value) {
      if (!value || value.lat == null || value.lon == null) {
        if (typeof globalShowToast === 'function') globalShowToast(tdResolveBadgeText('designer.where.verifyLocation', 'Verify the location first.'), 'warning');
        return;
      }
      var target = field || _tdPickerField || 'origin';
      tdSetField(canvasEl, target, value.name);
      var st = tdGetState();
      st[target + 'Lat'] = value.lat;
      st[target + 'Lon'] = value.lon;
      if (typeof globalShowToast === 'function') globalShowToast('📍 ' + (tdI18nFmt ? tdI18nFmt('designer.where.locationSet', '{name} set', { name: value.name }) : (value.name + ' set')), 'success');
      tdCloseLocationPicker();
    },
    // Clearing from INSIDE the picker must reach the trip, not just the
    // picker's own fields: the component resets itself and hands the removal
    // to its caller (docs: "persists the removal via the caller's onClear
    // callback"). Unwired, clearing the start point here left origin,
    // destination and stops untouched in the trip — the pill's ✕ and the
    // picker's Clear would have disagreed about what "removed" means.
    onClear: function () {
      if (pickerTarget === 'origin' && typeof tdClearStartPoint === 'function') {
        tdClearStartPoint(canvasEl);
      }
    }
  }, _tdLocationPickerOpts(pickerTarget, {
    initial: { name: existing.name, lat: existing.lat, lon: existing.lon },
    mapEnabled: typeof tdIsPluginEnabled === 'function' ? tdIsPluginEnabled('map') : undefined,
    exitEditOnApply: false
  }));
  globalThis._tdPickerApi = api;
  // Prefill an already-set location so edits start from the current value
  // (verified state → map preview + enabled apply).
  if (api && existing.lat != null && existing.lon != null && existing.name) {
    try { api.setValid(existing.name, existing.lat, existing.lon); } catch (_) {}
  } else if (api && existing.name) {
    var inputEl = document.getElementById('td-loc-input');
    if (inputEl) inputEl.value = existing.name;
  }
  var closeBtn = document.getElementById('td-loc-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', function () { tdCloseLocationPicker(); });
  }
};

globalThis.tdValidateManualLocation = function tdValidateManualLocation(canvasEl, field, rawValue) {
  if (!canvasEl || typeof window === 'undefined') return;
  var val = (rawValue || '').trim();
  var input = canvasEl.querySelector(field === 'origin' ? '#td-origin' : '#td-dest');
  // PR-TD.3: Validation classes target the .td-location-input wrapper div,
  // not the inner .td-li-val input. CSS uses :focus-within on the wrapper.
  var wrapper = canvasEl.querySelector(field === 'origin' ? '#td-origin-container' : '#td-dest-container');
  var msg = canvasEl.querySelector(field === 'origin' ? '#td-origin-msg' : '#td-dest-msg');
  if (!val) {
    // Clear validation state when empty.
    if (input) {
      try { if (wrapper) wrapper.classList.remove('valid', 'invalid', 'validating'); } catch (_) {}
    }
    if (msg) { msg.hidden = true; }
    return;
  }

  // Skip if the value hasn't changed from what's already set.
  var state = tdGetState();
  if (state[field] === val) return;

  // Set validating state.
  if (input) {
    try { if (wrapper) { wrapper.classList.remove('valid', 'invalid'); wrapper.classList.add('validating'); } } catch (_) {}
  }

  // Check if the input looks like "lat, lon" coordinates.
  var coordMatch = val.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      // Looks like valid coordinates — reverse-geocode to get a display name.
      if (window.API && typeof window.API.rpc === 'function') {
        window.cachedRpc('reverseGeocode', { lat: lat, lon: lon }, { ttl: 21600 })
          .then(function (name) {
            var display = (name && typeof name === 'string') ? name : (lat.toFixed(4) + ', ' + lon.toFixed(4));
            tdSetField(canvasEl, field, display);
            if (input) { input.value = display; if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
            if (msg) { msg.hidden = true; }
          })
          .catch(function () {
            var display = lat.toFixed(4) + ', ' + lon.toFixed(4);
            tdSetField(canvasEl, field, display);
            if (input) { input.value = display; if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
            if (msg) { msg.hidden = true; }
          });
      } else {
        var display = lat.toFixed(4) + ', ' + lon.toFixed(4);
        tdSetField(canvasEl, field, display);
        if (input) { if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
        if (msg) { msg.hidden = true; }
      }
      return;
    } else {
      // Invalid coordinate range.
      if (input) { if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('invalid'); } }
      if (msg) { msg.textContent = tdResolveBadgeText('designer.where.invalidCoords', 'Invalid coordinates. Use: lat, lon (e.g. 42.3, -122.8)'); msg.hidden = false; }
      return;
    }
  }
  // Not coordinates — treat as a city/place name. Store as-is: the LABEL the
  // user typed is what the pill shows. The name still needs a POSITION for
  // anything to be measured or drawn from it, so the placement seam is asked
  // for it here too (tdPlaceNamedTripPoints — a saved route by that name
  // answers immediately, otherwise the canonical forward-geocode does, and a
  // failed lookup simply leaves the point as typed).
  tdSetField(canvasEl, field, val);
  if (typeof tdPlaceNamedTripPoints === 'function') {
    try { tdPlaceNamedTripPoints(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  if (input) { if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
  if (msg) { msg.hidden = true; }
};

globalThis.tdMountInlineDetailPicker = function tdMountInlineDetailPicker(canvasEl) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector('#td-inline-distance-host');
  if (!host) return;
  var state = tdGetState();
  // Activity-aware presets (TODO): run/cycle chips swap in when the What
  // section's activity changes — pass the current activity at mount so the
  // canonical picker renders the matching preset set.
  var activity = (state && state.activity) || '';
  // Re-mount when the activity changed since the last mount: the preset
  // chips are baked into the HTML at mount time, so a run→cycle switch
  // must rebuild them (destroy the old instance first).
  var mountedAct = host.getAttribute && host.getAttribute('data-activity');
  if (host.getAttribute && host.getAttribute('data-mounted') === '1') {
    if (mountedAct === activity) return;
    if (canvasEl._tdDistanceApi && typeof canvasEl._tdDistanceApi.destroy === 'function') {
      try { canvasEl._tdDistanceApi.destroy(); } catch (_) {}
    }
    host.removeAttribute('data-mounted');
  }

  if (typeof window.globalGetTripDistancePickerHtml === 'function') {
    host.innerHTML = window.globalGetTripDistancePickerHtml({
      prefix: 'td-inline-dist',
      label: (typeof window !== 'undefined' && window.globalT && window.globalT('widget.tripDistance.label', 'Distance')) || 'Distance',
      value: state.distance || 0, min: 0, activity: activity
    });
  }
  if (typeof window.globalInitTripDistancePicker === 'function') {
    canvasEl._tdDistanceApi = window.globalInitTripDistancePicker('td-inline-dist', {
      onChange: function () {}, // popover mode — Confirm is authoritative
      onConfirm: function (km) {
        var s2 = tdGetState();
        s2.distance = typeof km === 'number' ? km : 0;
        // A typed distance is the reader's own answer: it outranks the chain
        // measurement in the shared label (tdTripDistanceLabel, form.mjs).
        s2.distanceSource = 'manual';
        tdCloseDetailPopover(canvasEl);
        tdRefreshDetailPillLabels(canvasEl);
        tdScheduleInspectorRefresh(canvasEl);
      },
      onCancel: function () { tdCloseDetailPopover(canvasEl); }
    }, { initial: state.distance || 0, min: 0, activity: activity });
    host.setAttribute('data-mounted', '1');
    host.setAttribute('data-activity', activity);
  }
};

globalThis.tdSeedInlineDetailPicker = function tdSeedInlineDetailPicker(canvasEl) {
  var api = canvasEl && canvasEl._tdDistanceApi;
  if (!api || typeof api.setValue !== 'function') return;
  var st = tdGetState();
  api.setValue(typeof st.distance === 'number' ? st.distance : 0);
};

/* Elevation gain — the Details section's third optional field (user request).
   The exact sibling of the distance pair above: same pill → popover pattern,
   same activity-aware presets, same "Confirm is authoritative" contract. It
   writes the EXISTING `ascent` state key in METRES — the key a calculated
   route already fills (map.mjs) and the key the draft already carries
   (wiring.mjs) — so a typed gain and a routed gain are one value with one
   reader rather than two numbers that can disagree. */
globalThis.tdMountInlineElevationPicker = function tdMountInlineElevationPicker(canvasEl) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector('#td-inline-elevation-host');
  if (!host) return;
  var state = tdGetState() || {};
  var activity = state.activity || '';
  var mountedAct = host.getAttribute && host.getAttribute('data-activity');
  if (host.getAttribute && host.getAttribute('data-mounted') === '1') {
    if (mountedAct === activity) return;
    if (canvasEl._tdElevationApi && typeof canvasEl._tdElevationApi.destroy === 'function') {
      try { canvasEl._tdElevationApi.destroy(); } catch (_) {}
    }
    host.removeAttribute('data-mounted');
  }

  var initial = (typeof state.ascent === 'number' && isFinite(state.ascent)) ? state.ascent : 0;
  if (typeof window.globalGetTripElevationPickerHtml === 'function') {
    host.innerHTML = window.globalGetTripElevationPickerHtml({
      prefix: 'td-inline-elev', label: 'Elevation gain',
      value: initial, activity: activity
    });
  }
  if (typeof window.globalInitTripElevationPicker === 'function') {
    canvasEl._tdElevationApi = window.globalInitTripElevationPicker('td-inline-elev', {
      onChange: function () {}, // popover mode — Confirm is authoritative
      onConfirm: function (m) {
        var s2 = tdGetState();
        // 0 is a REAL answer (a flat walk), so it is written as 0 rather than
        // treated as "unset" — that is what keeps a deliberate flat trip from
        // reading as blank next time.
        s2.ascent = (typeof m === 'number' && isFinite(m)) ? m : 0;
        // Provenance for the deployed draft: `wiring.mjs` defaults `ascent` to
        // 0 for a field nobody answered, so the restore only re-reads a 0 that
        // carries this mark — the one the user confirmed here.
        s2.ascentSet = true;
        tdCloseElevationPopover(canvasEl);
        tdRefreshDetailPillLabels(canvasEl);
        tdScheduleInspectorRefresh(canvasEl);
      },
      onCancel: function () { tdCloseElevationPopover(canvasEl); }
    }, { initial: initial, activity: activity });
    host.setAttribute('data-mounted', '1');
    host.setAttribute('data-activity', activity);
  }
};

globalThis.tdSeedInlineElevationPicker = function tdSeedInlineElevationPicker(canvasEl) {
  var api = canvasEl && canvasEl._tdElevationApi;
  if (!api || typeof api.setValue !== 'function') return;
  var st = tdGetState() || {};
  api.setValue((typeof st.ascent === 'number' && isFinite(st.ascent)) ? st.ascent : 0);
};

// ── The forecast location follows the walker's CHECK-INS ────────────────
// ONE conditions card now serves the designer and Active Trip, so it has to
// know WHERE the walker is. A check-in at stop B is the strongest signal in the
// app: from then on the card, the score, the risks and the daylight card should
// describe B, not the home base (user request 2026-11-19: "if checkin location B
// it should switch automatically to that forecast location").
//
// Pure: the caller applies `{ key, stamp }` to state. `stamp` is the check-in's
// own timestamp, stored on the state so a manual chip tap for the SAME check-in
// is not undone by the next repaint — only a NEWER check-in may move the card.
// A check-in whose place this trip no longer has is ignored rather than
// selecting a vanished stop.
globalThis.tdEnvForecastLocFromCheckinList = function tdEnvForecastLocFromCheckinList(list, state) {
  if (!Array.isArray(list) || !list.length || !state) return null;
  var dests = Array.isArray(state.destinations) ? state.destinations : [];
  var stamp = Number(state._tdForecastCheckinStamp) || 0;
  var opts = (typeof tdEnvLocOptions === 'function') ? (tdEnvLocOptions(state) || []) : [];
  for (var i = list.length - 1; i >= 0; i--) {
    var rec = list[i];
    if (!rec || typeof rec.timestamp !== 'number' || !(rec.timestamp > stamp)) continue;
    var m = /^wp[-_]?(\d+)$/i.exec(String(rec.wpId || ''));
    if (!m) continue;
    var idx = Number(m[1]);
    var key = null;
    if (idx < dests.length) key = 'destination-' + (idx + 1);
    else if (idx === dests.length && state.destination) key = 'destination';
    if (!key) continue;
    var ok = false;
    for (var oi = 0; oi < opts.length; oi++) {
      if (opts[oi] && opts[oi].key === key) { ok = true; break; }
    }
    if (ok) return { key: key, stamp: rec.timestamp };
  }
  return null;
};

globalThis.tdEnvRenderLocationSelector = function tdEnvRenderLocationSelector(card, state) {
  var row = card.querySelector('#td-env-loc-row');
  if (!row) return;
  var chips = card.querySelector('#td-env-loc-chips');
  var locRow = card.querySelector('.td-env-loc-row-inner');
  // Every path that has no location choice must CLEAR the chip list, not just
  // hide it. The labels live only in this DOM, so a hidden-but-populated list
  // keeps the removed route's locations alive and flashes them back the next
  // time the row is shown (user report: after removing a loaded route the
  // conditions card still listed the route's locations).
  var clearChips = function () {
    if (chips) { chips.innerHTML = ''; chips.hidden = true; }
    if (locRow) locRow.hidden = true;
  };
  // The row is the merged freshness + location bar — its visibility is
  // owned by tdEnvRenderFreshness (the status text must show even when
  // there is no location choice, and the "Waiting for a start date"
  // guidance now lives INSIDE the bar). Without origin/start date there
  // is nothing to choose yet — leave the bar visible and render no chips.
  if (!state.origin || !state.startDate) { clearChips(); return; }
  // This function only manages the dropdown
  // + refresh inside it.
  var opts = tdEnvLocOptions(state);
  if (!opts.length) { clearChips(); return; }
  // Follow the last check-in (before the selection is read, so the chips, the
  // prefill and every downstream card use the place the walker reached).
  // Cache-only: this moves the SELECTION; it never fetches.
  try {
    var _ckWc = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (_ckWc && typeof _ckWc.loadCheckins === 'function' && window.localStorage
        && typeof tdEnvForecastLocFromCheckinList === 'function') {
      var _ckHit = tdEnvForecastLocFromCheckinList(_ckWc.loadCheckins(window.localStorage), state);
      if (_ckHit && state) {
        state.envForecastLoc = _ckHit.key;
        state._tdForecastCheckinStamp = _ckHit.stamp;
      }
    }
  } catch (_) { /* check-ins are optional */ }
  var selected = tdEnvSelectedLocKey(state);
  // Self-heal a stale selection: the persisted key can point at a field
  // that was cleared since (destination removed in the Where section,
  // route cleared, Reset, or an extra stop removed). When the key no
  // longer exists among the current options, reset it to the first
  // available option (origin) so the chips, freshness banner, and
  // payload-coverage checks all follow the live state instead of a
  // vanished location (user report: preview not updated after clearing
  // the destination).
  var selectedExists = false;
  for (var oi = 0; oi < opts.length; oi++) {
    if (opts[oi].key === selected) { selectedExists = true; break; }
  }
  if (!selectedExists && opts.length) {
    selected = opts[0].key;
    if (state) state.envForecastLoc = opts[0].key;
  }
  // ONE rule for "is there a choice" (tdEnvLocHasChoice): the status line above
  // asks the same question to decide whether it should name the place or step
  // aside for the chip that already does (user request: no duplicated place).
  // The refresh button lives in the STATUS row (owned by tdWireEnvRefresh:
  // live weather only) and the chip row is what hides without a choice — the
  // card itself stays visible so the freshness text always renders.
  if (!tdEnvLocHasChoice(state)) { clearChips(); return; }
  // A choice exists: re-show the row. clearChips() hides it, so a route that
  // is removed and then re-applied must flip it back on.
  if (locRow) locRow.hidden = false;
  if (chips) chips.hidden = false;
  if (chips) {
    // Route-order chips (user request): Start → waypoints → Destination.
    // tdEnvLocOptions lists origin/destination/waypoints; reorder so the
    // pills read as the route (home, then each extra stop, then the
    // primary destination). Rebuild each render (labels follow edits).
    var ordered = [];
    var byKey = {};
    for (var oi2 = 0; oi2 < opts.length; oi2++) byKey[opts[oi2].key] = opts[oi2];
    if (byKey.origin) ordered.push(byKey.origin);
    if (state && state.destinations && state.destinations.length) {
      for (var wi = 0; wi < state.destinations.length; wi++) {
        var wpKey = 'destination-' + (wi + 1);
        if (byKey[wpKey]) ordered.push(byKey[wpKey]);
      }
    }
    if (byKey.destination) ordered.push(byKey.destination);
    chips.innerHTML = '';
    for (var ci = 0; ci < ordered.length; ci++) {
      (function (opt) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'td-env-loc-chip' + (opt.key === selected ? ' active' : '');
        chip.setAttribute('data-loc-key', opt.key);
        chip.setAttribute('aria-pressed', opt.key === selected ? 'true' : 'false');
        // No aria-label: it carried the chip's own text verbatim, i.e. the same
        // string stored twice — and it would silently WIN over a label that was
        // ever changed. A button with visible text is named by that text.
        var _tdLocChipIconSvg = function (kind) {
          var a = 'class="td-env-loc-chip-ico ul-ico-svg" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
          if (kind === 'home') {
            return '<svg ' + a + '><path d="M3 10.5 12 3l9 7.5"></path><path d="M5.5 9.8V20h13V9.8"></path><path d="M10 20v-5.5h4V20"></path></svg>';
          }
          if (kind === 'destination') {
            return '<svg ' + a + '><path d="M3 20h18"></path><path d="M5 20l7-12 7 12"></path><path d="M9.5 14.5 12 11l2.5 3.5"></path></svg>';
          }
          // waypoint
          return '<svg ' + a + '><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"></path><circle cx="12" cy="11" r="2"></circle></svg>';
        };
        if (opt && opt.icon) {
          chip.insertAdjacentHTML('beforeend', _tdLocChipIconSvg(opt.icon));
        }
        chip.appendChild(document.createTextNode(opt ? (opt.label || '') : ''));
        // Missing-forecast warning on the PLACE itself (user request): live
        // mode + no device copy for this key → amber "!" on the chip, cleared
        // by the next paint after a successful Refresh (AppCache.put). The
        // sr-only span carries the reason to assistive tech; the "!" is
        // decorative (aria-hidden) so the button's name stays the label.
        if (typeof tdEnvLocForecastMissing === 'function'
            && tdEnvLocForecastMissing(state, opt.key)) {
          chip.classList.add('td-env-loc-chip--missing');
          chip.setAttribute('title',
            tdI18nText('designer.env.loc.missingTip',
              'No forecast cached — tap Refresh to fetch it'));
          var missSr = document.createElement('span');
          missSr.className = 'td-sr-only';
          missSr.textContent = ' — ' + tdI18nText('designer.env.loc.missing', 'No forecast cached');
          chip.appendChild(missSr);
          var missDot = document.createElement('span');
          missDot.className = 'td-env-loc-miss';
          missDot.setAttribute('aria-hidden', 'true');
          missDot.textContent = '!';
          chip.appendChild(missDot);
        }
        chip.addEventListener('click', function () {
          // Paint the state THIS card was built from, not the global one. The
          // same card is mounted by the Briefing as well as the designer, and
          // `tdGetState()` there returns an empty trip — which repainted the
          // bar as "Waiting for a start date" the moment a chip was tapped
          // (user report: tapping Destination lost the chips and the
          // forecast). A designer host keeps the same answer either way; the
          // global read stays only as the fallback.
          var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
          if (!st) return;
          st.envForecastLoc = opt.key;
          // A SWAP IS A CACHE READ, NOT A FETCH (user request 2026-11-19:
          // "when we change the locations switcher we seem to auto refresh. but
          // it shouldn't be the case, we should load the forecast from the
          // cache. as in the trip designer create trip CTA (or manually) we
          // cache all the forecast for all the locations. the only time we
          // refresh is if the user actually uses the refresh button").
          // Create trip already cached every trip place, so the swap paints
          // that place's device copy and stops: no RPC, no forced refresh. A
          // place with no cached copy keeps the honest "No forecast cached —
          // tap Refresh" state and waits for the explicit Refresh control.
          if (typeof tdRefreshForecastForLocation === 'function') {
            tdRefreshForecastForLocation(null, st, false, true);
          }
          // The repaint below lands on tdScheduleForecastForLocation; mark the
          // place as handled so the settle debounce cannot turn this read into
          // a background fetch for the same swap.
          try {
            globalThis._tdForecastJustFetchedKey = (typeof _tdForecastLocKey === 'function')
              ? _tdForecastLocKey(st) : '';
            globalThis._tdForecastJustFetchedAt = Date.now();
            if (_tdForecastStableTimer) {
              clearTimeout(_tdForecastStableTimer);
              globalThis._tdForecastStableTimer = null;
            }
            globalThis._tdForecastPendingKey = null;
          } catch (_) { /* the scheduler skip is best-effort */ }
          // Then paint the selection itself, so the paths that fetch nothing
          // (demo forecast source, no start point, no RPC bridge) still move
          // the chips, the status line and the strip to the new place. The card
          // is passed EXPLICITLY: this chip belongs to it, and the same id is
          // mounted by more than one host (the designer and the Briefing's
          // ConditionsPreview), so a document-root lookup can paint the other
          // instance.
          tdRefreshEnvironmentPreview(null, st, card);
        });
        chips.appendChild(chip);
      })(ordered[ci]);
    }
  }
};

/**
 * The one key both weather seams agree on for "the place being previewed".
 *
 * The debounce below and the immediate fetch above must name the same place the
 * same way, or "this place was just asked for" cannot be decided.
 */
globalThis._tdForecastLocKey = function _tdForecastLocKey(state) {
  var locPayload = (typeof tdResolveForecastLocation === 'function')
    ? tdResolveForecastLocation(state) : null;
  if (!locPayload) return '';
  return (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload.lat + ',' + locPayload.lon).toLowerCase();
};

globalThis.tdScheduleForecastForLocation = function tdScheduleForecastForLocation(canvasEl, state) {
  if (!state || !state.origin) return;
  if (state.forecastSource !== 'live') return;
  var key = _tdForecastLocKey(state);
  if (!key) return;
  // A place that was JUST fetched does not need the debounce's second ask. The
  // debounce exists to wait for a TYPED location to settle; a chip tap fires the
  // fetch itself and then repaints the card, whose render lands here — so every
  // tap put two weather RPCs on the wire, and the strip fell back to the "hit
  // Refresh" guidance in the gap between them (the very flicker the tap was
  // meant to end: measured in the served app as loading → guidance → loading →
  // guidance per swap). The immediate fetch records itself below, so the
  // scheduled duplicate is skipped for the same place within the stability
  // window; a genuinely NEW place still schedules as before.
  if (key === globalThis._tdForecastJustFetchedKey
      && (Date.now() - (globalThis._tdForecastJustFetchedAt || 0)) < FORECAST_LOCATION_STABILITY_MS) {
    return;
  }
  if (key !== _tdForecastPendingKey) {
    globalThis._tdForecastPendingKey = key;
    if (_tdForecastStableTimer) clearTimeout(_tdForecastStableTimer);
    globalThis._tdForecastStableTimer = setTimeout(function () {
      globalThis._tdForecastStableTimer = null;
      globalThis._tdForecastPendingKey = null; // re-arm allowed on the next schedule
      var cur = (typeof tdGetState === 'function') ? tdGetState() : state;
      tdRefreshForecastForLocation(canvasEl, cur);
    }, FORECAST_LOCATION_STABILITY_MS);
  }
};

globalThis.tdRefreshForecastForLocation = function tdRefreshForecastForLocation(canvasEl, state, forceRefresh, cacheOnly) {
  if (!state || !state.origin) return;
  if (state.forecastSource !== 'live') return;
  var inspRoot = (typeof document !== 'undefined' && document.getElementById)
    ? document.getElementById('shell-inspector') : null;
  // forceRefresh: the Conditions card's manual Refresh button bypasses the
  // 5h throttle + the cachedRpc/AppCache TTL so it always hits the API.
  // cacheOnly: a forecast-location SWAP is a read of the device copies Create
  // trip cached for every place — it paints the cache and never fires an RPC
  // (user request 2026-11-19); only the Refresh control sets forceRefresh.
  // The auto-fetch (location settle / cold-mount re-entry) passes nothing
  // and stays throttled.
  //
  // Asking NOW supersedes the debounce (see the scheduler). Two halves, because
  // the two orderings both happen:
  //   • a timer already armed is dropped — every caller of this seam passes the
  //     CURRENT place, which is exactly what a fired timer would fetch again, so
  //     an armed ask is satisfied by this one (a tap during a typed location's
  //     settle window used to leave that timer to fire for the tapped place);
  //   • the place and moment are recorded, so the card repaint that follows this
  //     call (which schedules) cannot arm a second fetch for it.
  globalThis._tdForecastJustFetchedKey = _tdForecastLocKey(state);
  globalThis._tdForecastJustFetchedAt = Date.now();
  if (_tdForecastStableTimer) {
    clearTimeout(_tdForecastStableTimer);
    globalThis._tdForecastStableTimer = null;
  }
  globalThis._tdForecastPendingKey = null;
  tdFetchRealForecast(inspRoot, state, forceRefresh, cacheOnly);
};

globalThis._resolveDestCoords = function _resolveDestCoords(state) {
  if (!state || !state.destination || typeof state.destination !== 'string') return null;
  var m = state.destination.match(/^(\-?\d+\.?\d*)\s*[,;\s]\s*(\-?\d+\.?\d*)$/);
  if (!m) return null;
  var lat = parseFloat(m[1]);
  var lon = parseFloat(m[2]);
  if (isNaN(lat) || isNaN(lon)) return null;
  return [lat, lon];
};

globalThis.tdRequestLocation = function tdRequestLocation(canvasEl, field) {
  if (typeof window === 'undefined') return;
  var label = field === 'origin' ? tdResolveBadgeText('designer.where.startPoint', 'Start point') : tdResolveBadgeText('designer.where.endPoint', 'End point');

  // Try the geolocation path first (same pattern as globalRequestHomeLocation).
  var _applyGeoFix = function (lat, lon) {
    if (window.API && typeof window.API.rpc === 'function') {
      window.cachedRpc('reverseGeocode', { lat: lat, lon: lon }, { ttl: 21600 })
        .then(function (name) {
          if (name && typeof name === 'string') tdSetField(canvasEl, field, name);
          else tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
        })
        .catch(function () { tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4)); });
    } else {
      tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
    }
  };
  var gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
  if (gpsApi && typeof gpsApi.getFix === 'function') {
    try {
      gpsApi.getFix({ timeout: 10000 }).then(function (fix) { _applyGeoFix(fix.lat, fix.lon); }).catch(function () {
        tdOpenMapLocationPicker(canvasEl, field);
      });
      return;
    } catch (_) { /* fall through to map picker */ }
  }
  if (typeof navigator !== 'undefined' && navigator.geolocation &&
      typeof navigator.geolocation.getCurrentPosition === 'function') {
    try {
      navigator.geolocation.getCurrentPosition(
        function (pos) { _applyGeoFix(pos.coords.latitude, pos.coords.longitude); },
        function () { tdOpenMapLocationPicker(canvasEl, field); },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
      return;
    } catch (_) { /* fall through to map picker */ }
  }
  // Fallback: open MapView as a visual location picker (replaces browser prompt).
  tdOpenMapLocationPicker(canvasEl, field);
};
