/**
 * OverlayServices.mjs — Free POI / overlay data providers for map layers.
 * =====================================================================
 *
 * Single owner for fetching external points of interest that can be
 * rendered as Leaflet overlays on the app's OpenStreetMap base map.
 *
 * Providers:
 *   - Overpass API         : raw OSM tag queries (no key required)
 *   - TrailSplits API      : outdoor POI vector tiles + bbox JSON (no key)
 *   - LatLng Places API    : 500 req/day free nearby search (free account)
 *
 * Output: GeoJSON FeatureCollection-compatible arrays with normalized
 *         { id, type, geometry, properties } features so any consumer
 *         can pipe them straight into L.geoJSON() or custom renderers.
 *
 * Conventions:
 *   - ES module export + window mirror for legacy consumers.
 *   - Client-side uses native fetch; server-side falls back to
 *     window.httpFetch (sync) where available.
 *   - TTL caching via createTtlCache to respect public-instance rate
 *     limits and reduce redundant network calls.
 *   - No secrets, keys, or tokens are required for Overpass or
 *     TrailSplits; LatLng is optional and gated behind a config key.
 *
 * Tests: src/services/OverlayServices.tests.js
 */

var _createTtlCache = (typeof window !== 'undefined' && typeof window.createTtlCache === 'function')
  ? window.createTtlCache
  : function () {
      return {
        get: function () { return null; },
        put: function () {},
        clear: function () {}
      };
    };

var POI_CACHE_TTL_S = 1800;
var poiCache = _createTtlCache();
var inFlight = Object.create(null);

function _cacheKey(provider, kind, minLat, minLon, maxLat, maxLon) {
  return [
    'overlay:', provider,
    'kind:', String(kind || 'any'),
    'bbox:', minLat.toFixed(3), ',', minLon.toFixed(3), ',', maxLat.toFixed(3), ',', maxLon.toFixed(3)
  ].join('');
}

function _esc(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _isValidCoord(val, lo, hi) {
  return typeof val === 'number' && Number.isFinite(val) && val >= lo && val <= hi;
}

function _bboxToPolygon(minLat, minLon, maxLat, maxLon) {
  return {
    type: 'Polygon',
    coordinates: [[
      [minLon, minLat],
      [maxLon, minLat],
      [maxLon, maxLat],
      [minLon, maxLat],
      [minLon, minLat]
    ]]
  };
}

function _normalizeOverpassFeature(el, kind) {
  var lat = null;
  var lon = null;
  if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
    lat = el.lat;
    lon = el.lon;
  } else if (el.center && typeof el.center.lat === 'number' && typeof el.center.lon === 'number') {
    lat = el.center.lat;
    lon = el.center.lon;
  }
  if (lat == null || lon == null) return null;

  var tags = el.tags || {};
  var name = tags.name || tags.operator || '';
  var id = 'osm:' + el.type + '/' + String(el.id);

  return {
    id: id,
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      provider: 'overpass',
      kind: kind || tags.amenity || tags.tourism || tags.leisure || tags.shop || 'poi',
      name: name,
      tags: tags,
      lat: lat,
      lon: lon,
      osmType: el.type,
      osmId: el.id
    }
  };
}

function _normalizeTrailSplitsFeature(f, kind) {
  if (!f || typeof f.lat !== 'number' || typeof f.lon !== 'number') return null;
  var name = f.name || '';
  return {
    id: 'trailsplits:' + String(f.id || (f.lat + ':' + f.lon)),
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [f.lon, f.lat] },
    properties: {
      provider: 'trailsplits',
      kind: kind || f.kind || 'poi',
      name: name,
      tags: f.tags || {},
      lat: f.lat,
      lon: f.lon
    }
  };
}

function _normalizeLatLngFeature(f) {
  if (!f || typeof f.latitude !== 'number' || typeof f.longitude !== 'number') return null;
  var kind = (f.category || 'poi').toLowerCase();
  return {
    id: 'latlng:' + String(f.id || (f.latitude + ':' + f.longitude)),
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [f.longitude, f.latitude] },
    properties: {
      provider: 'latlng',
      kind: kind,
      name: f.name || '',
      tags: f.tags || {},
      lat: f.latitude,
      lon: f.longitude
    }
  };
}

function _buildOverpassQuery(kind, minLat, minLon, maxLat, maxLon) {
  var tagFilters = [];
  if (kind && kind !== 'any') {
    if (kind.indexOf('=') > -1) {
      tagFilters.push('[' + _esc(kind) + ']');
    } else {
      tagFilters.push('[amenity~"^(' + _esc(kind) + ')$"i]');
      tagFilters.push('[tourism~"^(' + _esc(kind) + ')$"i]');
      tagFilters.push('[leisure~"^(' + _esc(kind) + ')$"i]');
      tagFilters.push('[shop~"^(' + _esc(kind) + ')$"i]');
    }
  } else {
    tagFilters.push('[amenity]');
    tagFilters.push('[tourism]');
    tagFilters.push('[leisure]');
  }

  var parts = [
    '[out:json][timeout:25];',
    '(',
    'node' + tagFilters.join('') + '(' + minLat + ',' + minLon + ',' + maxLat + ',' + maxLon + ');',
    'way' + tagFilters.join('') + '(' + minLat + ',' + minLon + ',' + maxLat + ',' + maxLon + ');',
    'relation' + tagFilters.join('') + '(' + minLat + ',' + minLon + ',' + maxLat + ',' + maxLon + ');',
    ');',
    'out center body;'
  ];
  return parts.join('');
}

function _doFetch(url, opts) {
  if (typeof window === 'undefined') return Promise.reject(new Error('OverlayServices: window unavailable'));
  if (typeof window.fetch === 'function') {
    return window.fetch(url, opts).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return res.json();
    });
  }
  if (typeof window.httpFetch === 'function') {
    var response = window.httpFetch(url, opts);
    if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) {
      throw new Error('HTTP ' + response.getResponseCode() + ' for ' + url);
    }
    return Promise.resolve(JSON.parse(response.getContentText()));
  }
  return Promise.reject(new Error('OverlayServices: no fetch implementation available'));
}

function _requestTrailSplitsBbox(minLat, minLon, maxLat, maxLatB, kind, limit) {
  var url = 'https://trailsplits.com/pois/v1/bbox'
    + '?min_lat=' + encodeURIComponent(minLat)
    + '&min_lon=' + encodeURIComponent(minLon)
    + '&max_lat=' + encodeURIComponent(maxLat)
    + '&max_lon=' + encodeURIComponent(maxLonB)
    + '&limit=' + encodeURIComponent(String(limit || 200));

  if (kind && kind !== 'any') {
    url += '&kind=' + encodeURIComponent(kind);
  }

  return _doFetch(url, { headers: { 'Accept': 'application/json' } });
}

function _requestLatLngNearby(lat, lon, radius, kind, limit) {
  var url = 'https://api.latlng.work/v1/places/nearby'
    + '?lat=' + encodeURIComponent(lat)
    + '&lon=' + encodeURIComponent(lon)
    + '&radius=' + encodeURIComponent(Math.min(Math.max(radius || 1000, 100), 50000))
    + '&limit=' + encodeURIComponent(Math.min(limit || 50, 100));

  if (kind && kind !== 'any') {
    url += '&category=' + encodeURIComponent(kind);
  }

  return _doFetch(url, { headers: { 'Accept': 'application/json' } });
}

function _requestOverpass(kind, minLat, minLon, maxLat, maxLon) {
  var query = _buildOverpassQuery(kind, minLat, minLon, maxLat, maxLon);
  var url = 'https://overpass-api.de/api/interpreter';

  if (typeof window.fetch === 'function') {
    return window.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: 'data=' + encodeURIComponent(query)
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  if (typeof window.httpFetch === 'function') {
    var response = window.httpFetch(url, {
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      payload: 'data=' + encodeURIComponent(query)
    });
    if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) {
      throw new Error('HTTP ' + response.getResponseCode());
    }
    return Promise.resolve(JSON.parse(response.getContentText()));
  }

  return Promise.reject(new Error('OverlayServices: no POST fetch available for Overpass'));
}

var OverlayServices = {
  /**
   * Fetch POIs from a bounding box using a specific provider.
   *
   * @param {string} provider - 'overpass' | 'trailsplits' | 'latlng'
   * @param {string} kind     - OSM tag / category filter (e.g. 'drinking_water', 'shelter', 'toilet')
   * @param {number} minLat
   * @param {number} minLon
   * @param {number} maxLat
   * @param {number} maxLon
   * @param {Object} [opts]
   * @param {number} [opts.limit=200]
   * @param {boolean} [opts.forceRefresh=false]
   * @returns {Promise<Array>} Normalized GeoJSON features.
   */
  fetchBbox: function (provider, kind, minLat, minLon, maxLat, maxLon, opts) {
    if (!_isValidCoord(minLat, -90, 90)) return Promise.reject(new Error('minLat out of range'));
    if (!_isValidCoord(minLon, -180, 180)) return Promise.reject(new Error('minLon out of range'));
    if (!_isValidCoord(maxLat, -90, 90)) return Promise.reject(new Error('maxLat out of range'));
    if (!_isValidCoord(maxLon, -180, 180)) return Promise.reject(new Error('maxLon out of range'));
    if (minLat >= maxLat || minLon >= maxLon) return Promise.reject(new Error('Invalid bbox: min must be < max'));

    opts = opts || {};
    var limit = typeof opts.limit === 'number' ? opts.limit : 200;

    var cacheKey = _cacheKey(provider, kind || 'any', minLat, minLon, maxLat, maxLon);
    if (!opts.forceRefresh) {
      var cached = poiCache.get(cacheKey);
      if (cached) return Promise.resolve(cached);
    }

    if (inFlight[cacheKey]) return inFlight[cacheKey];

    var promise = (function () {
      switch ((provider || '').toLowerCase()) {
        case 'overpass':
          return _requestOverpass(kind || 'any', minLat, minLon, maxLat, maxLon)
            .then(function (data) {
              var features = [];
              var elements = (data && Array.isArray(data.elements)) ? data.elements : [];
              for (var i = 0; i < elements.length; i++) {
                var f = _normalizeOverpassFeature(elements[i], kind);
                if (f) features.push(f);
              }
              return features.slice(0, limit);
            });

        case 'trailsplits':
          return _requestTrailSplitsBbox(minLat, minLon, maxLat, maxLon, kind, limit)
            .then(function (data) {
              var features = [];
              var items = (data && Array.isArray(data.features)) ? data.features : [];
              for (var j = 0; j < items.length; j++) {
                var nf = _normalizeTrailSplitsFeature(items[j], kind);
                if (nf) features.push(nf);
              }
              return features.slice(0, limit);
            });

        case 'latlng': {
          var midLat = (minLat + maxLat) / 2;
          var midLon = (minLon + maxLon) / 2;
          var radius = Math.max(
            _haversineM(minLat, minLon, maxLat, minLon),
            _haversineM(minLat, minLon, minLat, maxLon)
          );
          return _requestLatLngNearby(midLat, midLon, Math.round(radius), kind, limit)
            .then(function (data) {
              var features = [];
              var places = (data && Array.isArray(data.places)) ? data.places : [];
              for (var k = 0; k < places.length; k++) {
                var lf = _normalizeLatLngFeature(places[k]);
                if (lf) features.push(lf);
              }
              return features.slice(0, limit);
            });
        }

        default:
          return Promise.reject(new Error('OverlayServices: unknown provider "' + provider + '"'));
      }
    })();

    promise = promise.then(function (features) {
      poiCache.put(cacheKey, features, POI_CACHE_TTL_S);
      delete inFlight[cacheKey];
      return features;
    }).catch(function (err) {
      delete inFlight[cacheKey];
      throw err;
    });

    inFlight[cacheKey] = promise;
    return promise;
  },

  /**
   * Convenience: fetch POIs around a center point using a radius.
   *
   * @param {string} provider - 'overpass' | 'trailsplits' | 'latlng'
   * @param {string} kind     - amenity/category filter
   * @param {number} lat
   * @param {number} lon
   * @param {number} radiusM  - search radius in metres
   * @param {Object} [opts]
   * @returns {Promise<Array>} Normalized GeoJSON features.
   */
  fetchNearby: function (provider, kind, lat, lon, radiusM, opts) {
    if (!_isValidCoord(lat, -90, 90)) return Promise.reject(new Error('lat out of range'));
    if (!_isValidCoord(lon, -180, 180)) return Promise.reject(new Error('lon out of range'));
    if (typeof radiusM !== 'number' || radiusM <= 0) return Promise.reject(new Error('radiusM must be positive'));

    var dLat = radiusM / 111320;
    var dLon = radiusM / (111320 * Math.cos(lat * Math.PI / 180));

    return this.fetchBbox(provider, kind,
      lat - dLat, lon - dLon,
      lat + dLat, lon + dLon,
      opts
    );
  },

  /**
   * Known overlay kinds for water / consumables / shelters.
   *
   * @returns {Array<string>}
   */
  getSupportedKinds: function () {
    return [
      'drinking_water',
      'water_point',
      'toilets',
      'toilet',
      'shelter',
      'shower',
      'fountain',
      'bench',
      'waste_basket',
      'picnic_site',
      'viewpoint',
      'parking',
      'fuel',
      'information',
      'any'
    ];
  },

  /**
   * Clear the in-memory POI cache.
   */
  clearCache: function () {
    poiCache.clear();
  }
};

export { OverlayServices };
if (typeof window !== 'undefined') {
  window.OverlayServices = OverlayServices;
}

function _haversineM(lat1, lon1, lat2, lon2) {
  var R = 6371000;
  var toRad = function (d) { return d * Math.PI / 180; };
  var dLat = toRad(lat2 - lat1);
  var dLon = toRad(lon2 - lon1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
        + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2))
        * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
