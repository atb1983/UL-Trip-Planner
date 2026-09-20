/* location.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
// The trip's point chain in route order — the ONE owner (js/route-ui-helpers.mjs)
// shared with the Trip Map Preview card, so the distance strip and the preview
// can never disagree about which points the trip has.
import { orderedTripPoints } from '../../route-ui-helpers.mjs';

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
 * its own shape check), else the same `geocode` RPC directly, which is the
 * documented fallback ActiveTripView's stop resolver uses. A failed or absent
 * geocode (offline, service down, unknown name) is null, never a guess.
 */
function _tdForwardGeocode(name) {
  try {
    var n = String(name == null ? '' : name).trim();
    if (!n) return Promise.resolve(null);
    var resolveFn = null;
    if (typeof window !== 'undefined' && window.LocationCoordinator
        && typeof window.LocationCoordinator.resolve === 'function') {
      resolveFn = window.LocationCoordinator.resolve.bind(window.LocationCoordinator);
    } else if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
      resolveFn = function (q) {
        return window.API.rpc('geocode', q).then(function (res) {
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
    if (state) {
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
    } else {
      originText.textContent = tdResolveBadgeText('designer.where.origin.empty', 'Set start point');
      pillOrigin.classList.remove('filled');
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
    } else {
      destText.textContent = tdResolveBadgeText('designer.where.dest.empty', 'Add end point (optional)');
      pillDest.classList.remove('filled');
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

  // Keep the straight-line route-distance readout in sync with the pills.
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
globalThis.tdRefreshRouteDistance = function tdRefreshRouteDistance(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function' || !state) return;
  var strip = canvasEl.querySelector('#td-route-dist');
  if (!strip) return;
  var totalEl = canvasEl.querySelector('[data-bind="td-route-dist-total"]');
  var legsEl = canvasEl.querySelector('[data-bind="td-route-dist-legs"]');
  if (!totalEl) { strip.hidden = true; return; }

  // Route-ordered points with known coordinates — from the SHARED resolver
  // (RouteUiHelpers.orderedTripPoints) so this strip and the Trip Map Preview
  // card measure and draw the same chain. It is a static import, so there is
  // no "bridge absent" fallback to keep in sync.
  var pts = orderedTripPoints(state);

  if (pts.length < 2) { strip.hidden = true; return; }

  var legs = [];
  var prev = pts[0];
  for (var pi = 1; pi < pts.length; pi++) {
    var km = tdComputeHaversineDistance(prev.lat, prev.lon, pts[pi].lat, pts[pi].lon);
    if (km < 0.05) continue; // duplicate/zero-length pick — skip the gap
    legs.push(km);
    prev = pts[pi];
  }
  if (!legs.length) { strip.hidden = true; return; }
  var total = 0;
  for (var li = 0; li < legs.length; li++) total += legs[li];

  strip.hidden = false;
  totalEl.textContent = tdResolveBadgeText('designer.where.distTotal', '≈ {km} km total')
    .replace('{km}', _tdDistFmt(total));
  if (legsEl) {
    legsEl.textContent = legs.length > 1
      ? legs.map(_tdDistFmt).join(' + ') + ' km'
      : '';
  }
  strip.title = tdResolveBadgeText('designer.where.distHint', 'Straight-line distance between your selected points');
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
      // WHERE pair offered "Save to Routes" for a route with no end point,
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
    destPill.setAttribute('aria-label', tdResolveBadgeText('designer.where.dest.aria', 'Set end point'));
    destPill.addEventListener('click', function (ev) {
      if (ev && ev.target && typeof ev.target.closest === 'function'
        && ev.target.closest('.td-pill-clear')) return;
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
    });
    destPill.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
      }
    });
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
    hint: tdResolveBadgeText('designer.picker.hint', 'Type a place name or coordinates. Tap 📍 to use your current location.'),
    rootClass: 'sl-root td-loc-root',
    headerHtml: headerHtml
  });
};

globalThis._tdInitLocationPicker = function _tdInitLocationPicker(canvasEl, field) {
  if (typeof window === 'undefined' || typeof window.globalInitSetLocationPicker !== 'function') return;
  var existing = _tdFieldHome(field || _tdPickerField || 'origin');
  var api = window.globalInitSetLocationPicker('td-loc', {
    onApply: function (value) {
      if (!value || value.lat == null || value.lon == null) {
        if (typeof globalShowToast === 'function') globalShowToast('Verify the location first.', 'warning');
        return;
      }
      var target = field || _tdPickerField || 'origin';
      tdSetField(canvasEl, target, value.name);
      var st = tdGetState();
      st[target + 'Lat'] = value.lat;
      st[target + 'Lon'] = value.lon;
      if (typeof globalShowToast === 'function') globalShowToast('📍 ' + value.name + ' set', 'success');
      tdCloseLocationPicker();
    }
  }, {
    initial: { name: existing.name, lat: existing.lat, lon: existing.lon },
    mapEnabled: typeof tdIsPluginEnabled === 'function' ? tdIsPluginEnabled('map') : undefined,
    exitEditOnApply: false
  });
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
  // Not coordinates — treat as a city/place name. Store as-is.
  tdSetField(canvasEl, field, val);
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
      prefix: 'td-inline-dist', label: 'Distance',
      value: state.distance || 0, min: 0, activity: activity
    });
  }
  if (typeof window.globalInitTripDistancePicker === 'function') {
    canvasEl._tdDistanceApi = window.globalInitTripDistancePicker('td-inline-dist', {
      onChange: function () {}, // popover mode — Confirm is authoritative
      onConfirm: function (km) {
        var s2 = tdGetState();
        s2.distance = typeof km === 'number' ? km : 0;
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
        chip.textContent = opt.label;
        chip.addEventListener('click', function () {
          var st = tdGetState();
          st.envForecastLoc = opt.key;
          // The tap IS the request (user report: "when switching between
          // forecast locations, there is a brief moment where it says 'Hit
          // Refresh to fetch conditions for Waypoint 2' … we just need to show
          // a loading indicator"). A chip tap fetches the place it selects,
          // through the same throttled path the Where edit uses, and the order
          // below is what keeps the swap from flashing the guidance: the fetch
          // paints the device copy of that place when there is one (no empty
          // frame, no waiting), and otherwise states that the fetch is
          // running. The canvas arg is unused by that seam — it resolves the
          // inspector root itself, the same way mount/flash call it.
          if (typeof tdRefreshForecastForLocation === 'function') {
            tdRefreshForecastForLocation(null, st);
          }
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

globalThis.tdRefreshForecastForLocation = function tdRefreshForecastForLocation(canvasEl, state, forceRefresh) {
  if (!state || !state.origin) return;
  if (state.forecastSource !== 'live') return;
  var inspRoot = (typeof document !== 'undefined' && document.getElementById)
    ? document.getElementById('shell-inspector') : null;
  // forceRefresh: the Conditions card's manual Refresh button bypasses the
  // 5h throttle + the cachedRpc/AppCache TTL so it always hits the API.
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
  tdFetchRealForecast(inspRoot, state, forceRefresh);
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
  if (typeof navigator !== 'undefined' && navigator.geolocation &&
      typeof navigator.geolocation.getCurrentPosition === 'function') {
    try {
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          var lat = pos.coords.latitude;
          var lon = pos.coords.longitude;
          // Reverse geocode via the existing RPC contract.
          if (window.API && typeof window.API.rpc === 'function') {
            window.cachedRpc('reverseGeocode', { lat: lat, lon: lon }, { ttl: 21600 })
              .then(function (name) {
                if (name && typeof name === 'string') {
                  tdSetField(canvasEl, field, name);
                } else {
                  // RPC returned empty — fall through to formatted coords.
                  tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
                }
              })
              .catch(function () {
                // RPC failed — use formatted coords as fallback.
                tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
              });
          } else {
            tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
          }
        },
        function () {
          // Geolocation denied or failed — open MapView as location picker.
          tdOpenMapLocationPicker(canvasEl, field);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
      return;
    } catch (_) { /* fall through to map picker */ }
  }
  // Fallback: open MapView as a visual location picker (replaces browser prompt).
  tdOpenMapLocationPicker(canvasEl, field);
};
