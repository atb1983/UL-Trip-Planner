/**
 * osm-poi-sets.mjs — the OSM POI import sets behind the Map panel's
 * More → Developer → Import … items.
 * =================================================================
 *
 * The import used to exist only for water (`amenity=drinking_water` +
 * `natural=spring`, hard-coded in MapPanel). The selectors, the Overpass query
 * and the element→POI mapping now live here so another set is a table entry
 * rather than a second copy of the query, and so the mapping is testable
 * without a browser (js/osm-poi-sets.tests.js).
 *
 * WHAT A SET IS. One row per import item: the Overpass selectors to send, the
 * `pointType` the imported POI gets, and the fallback name for an element that
 * carries no `name` tag. Every `pointType` must exist in POINT_TYPES
 * (`js/route-ui-helpers.mjs`), because the POI list renders its icon/tint from
 * that catalogue — a set naming a type the catalogue does not know would import
 * points the list cannot draw.
 *
 * ONE QUERY PER SET, no routing: the caller runs the string `buildOsmPoiQuery`
 * returns against the Overpass ladder it already has, and reads the fallback
 * provider's XML through js/osm-api-0.6.mjs. Nothing here fetches.
 */
import { parseOsmApiNodes } from './osm-api-0.6.mjs';

/** The sets, keyed by the action suffix the Map panel's menu uses. */
export const OSM_POI_SETS = {
  water: {
    labelKey: 'panel.map.importWaterOsm',
    fallbackName: 'Water source',
    pointType: 'water',
    selectors: [
      'node["amenity"="drinking_water"]',
      'node["natural"="spring"]',
      'node["amenity"="water_point"]'
    ]
  },
  shelters: {
    labelKey: 'panel.map.importSheltersOsm',
    fallbackName: 'Shelter',
    pointType: 'shelter',
    selectors: [
      'node["amenity"="shelter"]',
      'node["tourism"="alpine_hut"]',
      'node["tourism"="wilderness_hut"]'
    ]
  },
  food: {
    labelKey: 'panel.map.importFoodOsm',
    fallbackName: 'Food stop',
    pointType: 'food',
    selectors: [
      'node["amenity"="cafe"]',
      'node["amenity"="restaurant"]',
      'node["amenity"="bakery"]',
      'node["amenity"="fast_food"]'
    ]
  },
  views: {
    labelKey: 'panel.map.importViewsOsm',
    fallbackName: 'Viewpoint',
    // A peak is a summit, a viewpoint is a landmark; `resolvePointType`
    // reads the tag rather than giving the whole set one type.
    pointType: 'landmark',
    selectors: [
      'node["tourism"="viewpoint"]',
      'node["natural"="peak"]'
    ]
  },
  trailheads: {
    labelKey: 'panel.map.importTrailheadsOsm',
    fallbackName: 'Trailhead',
    pointType: 'trailhead',
    selectors: [
      'node["highway"="trailhead"]',
      'node["information"="trailhead"]'
    ]
  }
};

/** The set for a key, or null. Never throws on an unknown key: the menu and the
 *  handler are two files apart, and a stale action must answer "no such set". */
export function osmPoiSet(key) {
  return (typeof key === 'string' && Object.prototype.hasOwnProperty.call(OSM_POI_SETS, key))
    ? OSM_POI_SETS[key]
    : null;
}

/** The Overpass QL for one set inside a bbox, or null for bad input.
 *  `[timeout:15]` is the SERVER's budget and must stay shorter than the
 *  client's abort (MapPanel's `_OVERPASS_ATTEMPT_MS`, 20 s). */
export function buildOsmPoiQuery(key, bbox) {
  var set = osmPoiSet(key);
  if (!set || !bbox) return null;
  var s = Number(bbox.south), w = Number(bbox.west);
  var n = Number(bbox.north), e = Number(bbox.east);
  if (![s, w, n, e].every(Number.isFinite)) return null;
  if (s < -90 || n > 90 || w < -180 || e > 180 || s >= n || w >= e) return null;
  var box = s + ',' + w + ',' + n + ',' + e;
  var body = set.selectors.map(function (sel) { return sel + '(' + box + ');'; }).join('');
  return '[out:json][timeout:15];(' + body + ');out body;';
}

/** The `pointType` for an element: the set's own, except a peak inside the
 *  `views` set, which is a summit. */
export function resolvePointType(tags, key) {
  var set = osmPoiSet(key);
  if (!set) return null;
  var t = (tags && typeof tags === 'object') ? tags : {};
  if (key === 'views' && t.natural === 'peak') return 'summit';
  return set.pointType;
}

/** Does this element's tags match one of the set's selectors? Overpass
 *  results already do; the OSM API `/map` fallback returns EVERY element in the
 *  box, so without this filter every bench and waste basket in the area would
 *  be imported as a water source. */
export function matchesSet(tags, key) {
  var set = osmPoiSet(key);
  if (!set || !tags || typeof tags !== 'object') return false;
  return set.selectors.some(function (sel) {
    var m = /^node\["([^"]+)"="([^"]+)"\]$/.exec(sel);
    return !!m && tags[m[1]] === m[2];
  });
}

/**
 * OSM `ele` tag → metres, or null. OSM defines `ele` in metres, so only a
 * bare number (optionally suffixed `m`) is read: a `ft` value is a tagging
 * error and is NOT converted — inventing a unit conversion would turn one bad
 * tag into a wrong number shown as fact. Rounded to 0.1 m, the precision OSM
 * itself carries.
 */
export function parseOsmElevation(value) {
  if (value == null) return null;
  var m = /^\s*(-?\d+(?:\.\d+)?)\s*m?\s*$/i.exec(String(value));
  if (!m) return null;
  var n = Number(m[1]);
  if (!Number.isFinite(n) || n < -500 || n > 9000) return null;
  return Math.round(n * 10) / 10;
}

/** Map one element to POI fields, or null when it is not a place (no
 *  coordinates — a way/relation area), the set is unknown, or the tags do not
 *  belong to the set. */
export function poiFieldsFromElement(el, key) {
  var set = osmPoiSet(key);
  if (!set || !el) return null;
  var lat = Number(el.lat), lon = Number(el.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  var tags = (el.tags && typeof el.tags === 'object') ? el.tags : {};
  if (!matchesSet(tags, key)) return null;
  var name = tags.name || tags['name:en'] || set.fallbackName;
  var fields = {
    name: String(name).slice(0, 120),
    lat: lat,
    lon: lon,
    pointType: resolvePointType(tags, key)
  };
  // A peak carries its height as `ele`; imported summits used to arrive with
  // no elevation at all, so their map tooltip could never state one even
  // though the source data had it. Absent/invalid tag → no key (never null),
  // so the stored record stays exactly what the store already expects.
  var elev = parseOsmElevation(tags.ele);
  if (elev != null) fields.elev = elev;
  return fields;
}

/**
 * Parse the OSM API 0.6 XML the fallback provider answers with into the
 * `{ lat, lon, tags }` elements `poiFieldsFromElement` takes. The reader itself
 * lives in js/osm-api-0.6.mjs, which the path overlay also uses — one parser
 * for the one provider, not a copy per consumer.
 */
export function parseOsmApiXml(xml) {
  return parseOsmApiNodes(xml);
}

/** The POI-list dedupe key. Five decimals is ~1 m: two OSM nodes closer than
 *  that are the same water tap drawn twice, and importing the same area twice
 *  must not double the list. */
export function poiDedupeKey(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  return lat.toFixed(5) + ',' + lon.toFixed(5);
}
