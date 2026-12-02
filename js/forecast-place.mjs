/* forecast-place.mjs — the ONE owner of the three forecast verbs every surface
 * was implementing itself:
 *
 *   1. resolvePlaces(tripOrDraft) → the trip's places in route order
 *      (origin → waypoints → destination), each { key, label, lat, lon }.
 *   2. readCached(place)        → the device copy for that place, or null.
 *      Reads AppCache ONLY. Never calls the RPC, never refreshes.
 *   3. refresh(place)           → an EXPLICIT request (only a Refresh control
 *      calls this) through the shared cachedRpc, forcing both caches.
 *   4. nearby(a, b) / findNearby(place, places) → the 50 km reuse rule: two
 *      places in one weather cell share one forecast (the common 12 km
 *      start → destination case). readCached applies this itself, so a swap
 *      paints a nearby place's copy instead of "No forecast cached".
 *
 * The payload key is `{ lat, lon, name }` in that order — the shape the
 * weather RPC and AppCache already use. A rebuilt payload with different key
 * order is a silent cache miss, which is why the args are built in one place.
 */
var ForecastPlace = (function () {
  var NEARBY_KM = 50;
  var DEG = Math.PI / 180;

  function haversineKm(a, b) {
    if (!a || !b) return Infinity;
    var la1 = Number(a.lat), lo1 = Number(a.lon), la2 = Number(b.lat), lo2 = Number(b.lon);
    if (!isFinite(la1) || !isFinite(lo1) || !isFinite(la2) || !isFinite(lo2)) return Infinity;
    var dLat = (la2 - la1) * DEG;
    var dLon = (lo2 - lo1) * DEG;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(la1 * DEG) * Math.cos(la2 * DEG) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 6371.0088 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }

  function nearby(a, b, radiusKm) {
    var limit = (typeof radiusKm === 'number' && isFinite(radiusKm) && radiusKm > 0) ? radiusKm : NEARBY_KM;
    return haversineKm(a, b) <= limit;
  }

  function coordOf(place) {
    if (!place || typeof place !== 'object') return null;
    // A MISSING coordinate is not (0, 0). `Number(null)` is 0, so a name-only
    // stop used to resolve to the Gulf of Guinea — which made it look pinned,
    // sent it down the coordinate path, and hid the name-keyed cache entry it
    // actually had (user report 2026-11-19: the typed destination showed an
    // empty card although its forecast was cached).
    if (place.lat === null || place.lat === undefined || place.lat === ''
        || place.lon === null || place.lon === undefined || place.lon === '') return null;
    var lat = Number(place.lat);
    var lon = Number(place.lon);
    return (isFinite(lat) && isFinite(lon)) ? { lat: lat, lon: lon } : null;
  }

  function makePlace(label, lat, lon, key) {
    var labelText = String(label || '').trim();
    var c = coordOf({ lat: lat, lon: lon });
    return {
      key: String(key || labelText || (c ? (c.lat + ',' + c.lon) : '')).trim().toLowerCase(),
      label: labelText || (c ? (c.lat + ',' + c.lon) : ''),
      lat: c ? c.lat : null,
      lon: c ? c.lon : null,
    };
  }

  /**
   * The trip's forecast places, route order, de-duplicated by key.
   * Accepts either the designer STATE (origin/destination/destinations with
   * optional Lat/Lon fields) or a persisted DRAFT (destinations as objects,
   * destination as a name, lat/lon on the entries). No surface keeps a copy.
   */
  function resolvePlaces(trip) {
    var out = [];
    var seen = {};
    var push = function (p) {
      if (!p || !p.key) return;
      if (seen[p.key]) return;
      seen[p.key] = true;
      out.push(p);
    };
    if (!trip || typeof trip !== 'object') return out;
    var list = Array.isArray(trip.destinations) ? trip.destinations : [];
    var anyCoord = false;
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d && typeof d === 'object' && coordOf(d)) { anyCoord = true; break; }
    }
    push(makePlace(trip.origin || trip.originName, trip.originLat, trip.originLon, 'origin'));
    // `destinations` may be labels (state) or objects with coords (draft).
    for (var di = 0; di < list.length; di++) {
      var item = list[di];
      if (item && typeof item === 'object') {
        var n = item.name || item.title || ('Waypoint ' + (di + 1));
        push(makePlace(n, item.lat, item.lon, 'wp_' + di));
      } else if (item) {
        // String stops (designer state) are labels without coordinates; they
        // still need a UNIQUE key or a second stop and the destination all
        // collapse into one `dest` entry.
        push(makePlace(item, null, null, 'wp_' + di));
      }
    }
    if (!anyCoord && trip.destination) {
      push(makePlace(trip.destination, trip.destinationLat, trip.destinationLon, 'dest'));
    } else if (anyCoord && trip.destination && !list.length) {
      push(makePlace(trip.destination, trip.destinationLat, trip.destinationLon, 'dest'));
    }
    // A state's own coords for the START can live under origin* — makePlace
    // above took them; a string-only origin still names the place.
    return out;
  }

  function cacheArgs(place) {
    var c = coordOf(place);
    if (!c) return null;
    return { lat: c.lat, lon: c.lon, name: place && place.label ? place.label : '' };
  }

  // A cached forecast arrives in TWO shapes: the modern `getWeatherForecast`
  // payload (`current` + `days`) and the older `getCurrentWeather` reading
  // (`temp`). Accepting only `temp` made every real forecast a cache MISS, so a
  // place the device HAD data for read as "no forecast" (user report
  // 2026-11-19: switching to the destination emptied the card).
  function hasForecast(data) {
    if (!data || typeof data !== 'object') return false;
    if (typeof data.temp === 'number') return true;
    if (Array.isArray(data.days) && data.days.length > 0) return true;
    return !!(data.current && typeof data.current === 'object');
  }

  function readEntry(method, args) {
    if (typeof window === 'undefined' || !window.AppCache) return null;
    var AppCache = window.AppCache;
    var data = (typeof AppCache.get === 'function') ? AppCache.get(method, args) : null;
    return hasForecast(data) ? data : null;
  }

  /**
   * The device copy for `place`, or null. NEVER fetches: this is the read every
   * mount and every location swap makes. When the place itself has no entry,
   * the nearest TRIP place within 50 km answers (one weather cell, one copy)
   * and the returned payload is stamped `_locKey` for the place it answers for,
   * so a coverage check cannot mistake it for another location.
   */
  function readCached(place, places) {
    if (typeof window === 'undefined' || !window.AppCache) return null;
    var c = coordOf(place);
    var methods = ['getWeatherForecast', 'getCurrentWeather'];
    // A place typed by NAME (no pin yet) is cached under its own name by the
    // fetch that geocoded it, so the name IS its key. No distance reuse is
    // possible without coordinates, but an exact name hit is not a miss.
    if (!c) {
      var nm = String((place && (place.label || place.name || place.key)) || '').trim();
      if (!nm) return null;
      for (var ni = 0; ni < methods.length; ni++) {
        var byName = readEntry(methods[ni], nm) || readEntry(methods[ni], { name: nm });
        if (byName) { byName._locKey = nm.toLowerCase(); return byName; }
      }
      return null;
    }
    var key = (c.lat + ',' + c.lon).toLowerCase();
    for (var mi = 0; mi < methods.length; mi++) {
      var args = { lat: c.lat, lon: c.lon, name: (place && place.label) || '' };
      var direct = readEntry(methods[mi], args);
      if (direct) { direct._locKey = key; return direct; }
      var coordOnly = readEntry(methods[mi], { lat: c.lat, lon: c.lon });
      if (coordOnly) { coordOnly._locKey = key; return coordOnly; }
    }
    // 50 km reuse: the nearest trip place that HAS a copy answers.
    var list = Array.isArray(places) && places.length ? places : resolvePlaces(place && place.trip);
    var best = null, bestKm = Infinity;
    for (var i = 0; i < list.length; i++) {
      var cand = list[i];
      // Skip the asked place itself — but only when both actually carry a key:
      // plain {lat,lon,label} places (a caller's quick list) have none, and
      // `undefined === undefined` used to skip every candidate.
      if (!cand || (cand.key && place && place.key && cand.key === place.key)) continue;
      var cc = coordOf(cand);
      if (!cc) continue;
      var km = haversineKm(place, cand);
      if (!(km <= NEARBY_KM) || km >= bestKm) continue;
      var found = null;
      for (var m2 = 0; m2 < methods.length && !found; m2++) {
        found = readEntry(methods[m2], { lat: cc.lat, lon: cc.lon, name: cand.label || '' })
          || readEntry(methods[m2], { lat: cc.lat, lon: cc.lon });
      }
      if (found) { best = found; bestKm = km; }
    }
    if (best) {
      var copy = {};
      for (var k in best) {
        if (Object.prototype.hasOwnProperty.call(best, k)) copy[k] = best[k];
      }
      copy._locKey = key;
      return copy;
    }
    return null;
  }

  /** EXPLICIT refresh — only a Refresh control may call this. */
  function refresh(place) {
    var args = cacheArgs(place);
    if (!args || typeof window === 'undefined' || typeof window.cachedRpc !== 'function') return null;
    // 'auto' — the picked source answers (see API.resolveWeatherRpcArgs).
    return window.cachedRpc('getWeatherForecast', args, 'auto', false, { forceRefresh: true });
  }

  function findNearby(place, places, radiusKm) {
    var list = Array.isArray(places) ? places : [];
    var limit = (typeof radiusKm === 'number') ? radiusKm : NEARBY_KM;
    var best = null, bestKm = Infinity;
    for (var i = 0; i < list.length; i++) {
      var cand = list[i];
      if (!cand) continue;
      var km = haversineKm(place, cand);
      if (km <= limit && km < bestKm) { best = cand; bestKm = km; }
    }
    return best ? { place: best, km: bestKm } : null;
  }

  return {
    NEARBY_KM: NEARBY_KM,
    haversineKm: haversineKm,
    nearby: nearby,
    findNearby: findNearby,
    resolvePlaces: resolvePlaces,
    readCached: readCached,
    refresh: refresh,
    cacheArgs: cacheArgs,
  };
})();

if (typeof window !== 'undefined') window.ForecastPlace = ForecastPlace;
if (typeof globalThis !== 'undefined') globalThis.ForecastPlace = ForecastPlace;

export { ForecastPlace };
export default ForecastPlace;
