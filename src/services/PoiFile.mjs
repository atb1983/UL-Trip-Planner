/**
 * src/services/PoiFile.mjs — POIs out of a file, and a file out of POIs.
 *
 * The user's places live in `poi_places` (server) behind PoiStore. This module
 * is the FILE half of that library and nothing else: pure functions that turn
 * file text into validated place rows and saved places back into a file. No
 * DOM, no store, no network — so the import can be tested without a browser.
 *
 * Formats:
 *   • IN  — GeoJSON (FeatureCollection, a single Feature, a bare array of
 *           `{ name, lat, lon }`, or `{ pois: [...] }`), and GPX `<wpt>` rows
 *           (what Garmin, OSM and Google My Maps hand a walker).
 *   • OUT — GeoJSON FeatureCollection, a Point per place. The same text the
 *           importer reads, so an export always round-trips.
 *
 * Everything a file may claim is bounded here the way the server bounds it
 * (server/rpc/pois.js: name ≤ 120, note ≤ 500, types ≤ 40/80, finite in-range
 * coordinates). A file is untrusted input: a row that fails those checks is
 * COUNTED AND DROPPED, never stored with a repaired guess.
 */

/** Refuse a file bigger than this before reading it (a POI file is small). */
export const POI_FILE_MAX_BYTES = 4 * 1024 * 1024;

/** Rows a single import may add. Matches the per-user ceiling in server/rpc/pois.js. */
export const POI_IMPORT_MAX_ROWS = 500;

const MAX_NAME = 120;
const MAX_NOTE = 500;
const MAX_TYPE = 40;
const MAX_CUSTOM_TYPE = 80;

/** Identity for de-duplicating an import against what is already saved: the
 *  name as written, plus the coordinates at ~1 m. Re-importing the same file
 *  therefore adds nothing the second time. */
export function poiKey(poi) {
  if (!poi) return '';
  const name = String(poi.name == null ? '' : poi.name).trim().toLowerCase();
  const lat = Number(poi.lat);
  const lon = Number(poi.lon);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  return name + '|' + lat.toFixed(5) + '|' + lon.toFixed(5);
}

function clampText(value, max) {
  if (value === undefined || value === null) return '';
  const s = String(value).trim();
  return s ? s.slice(0, max) : '';
}

function inRange(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

/** XML text → the characters it denotes (&amp; &lt; &#233; …). */
/** The named entities a place name actually carries (accents across the
 *  languages this app is used in, plus the punctuation a GPX may hold). Named
 *  entities outside this set are left as written rather than guessed at. */
const XML_NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', Aacute: 'Á', agrave: 'à', Agrave: 'À', acirc: 'â', Acirc: 'Â', atilde: 'ã', Atilde: 'Ã', auml: 'ä', Auml: 'Ä', aring: 'å', Aring: 'Å',
  eacute: 'é', Eacute: 'É', egrave: 'è', Egrave: 'È', ecirc: 'ê', Ecirc: 'Ê', euml: 'ë', Euml: 'Ë',
  iacute: 'í', Iacute: 'Í', igrave: 'ì', Igrave: 'Ì', icirc: 'î', Icirc: 'Î', iuml: 'ï', Iuml: 'Ï',
  oacute: 'ó', Oacute: 'Ó', ograve: 'ò', Ograve: 'Ò', ocirc: 'ô', Ocirc: 'Ô', otilde: 'õ', Otilde: 'Õ', ouml: 'ö', Ouml: 'Ö', oslash: 'ø', Oslash: 'Ø',
  uacute: 'ú', Uacute: 'Ú', ugrave: 'ù', Ugrave: 'Ù', ucirc: 'û', Ucirc: 'Û', uuml: 'ü', Uuml: 'Ü',
  ntilde: 'ñ', Ntilde: 'Ñ', ccedil: 'ç', Ccedil: 'Ç', szlig: 'ß',
  ndash: '–', mdash: '—', hellip: '…', deg: '°', middot: '·', euro: '€',
};

export function decodeXmlText(value) {
  const s = String(value == null ? '' : value);
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body) => {
    const named = XML_NAMED;
    if (named[body]) return named[body];
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try { return String.fromCodePoint(code); } catch (_) { return whole; }
      }
    }
    return whole;
  });
}

/** One candidate row, bounded and typed. Returns null for a row no store
 *  should accept (missing name or out-of-range coordinates). */
function buildPoi(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  const name = clampText(raw.name, MAX_NAME);
  if (!name || !inRange(lat, lon)) return null;
  const poi = { name, lat, lon };
  const pointType = clampText(raw.pointType, MAX_TYPE);
  const customPointType = clampText(raw.customPointType, MAX_CUSTOM_TYPE);
  if (pointType) poi.pointType = pointType;
  else if (customPointType) poi.customPointType = customPointType;
  const note = clampText(raw.note, MAX_NOTE);
  if (note) poi.note = note;
  const elev = Number(raw.elev);
  if (Number.isFinite(elev)) poi.elev = elev;
  return poi;
}

/** A file's own type text → one of the app's catalog keys, or a custom label.
 *  Matching is exact (case-insensitive) on the key: guessing that "Spring"
 *  means "water" would be the importer inventing a fact the file did not say. */
function typeFields(rawType, typeKeys) {
  const text = clampText(rawType, MAX_CUSTOM_TYPE);
  if (!text) return {};
  const keys = Array.isArray(typeKeys) ? typeKeys : [];
  const lower = text.toLowerCase();
  for (let i = 0; i < keys.length; i++) {
    const key = String(keys[i] || '');
    if (key && key.toLowerCase() === lower) return { pointType: key };
  }
  // Unknown to this build keeps the file's own words as a custom type, so the
  // place still says what the file said.
  return { customPointType: text };
}

/** GeoJSON geometry|bare row → { lat, lon } (null when there is no position). */
function positionOf(feature) {
  const geom = (feature && feature.geometry) ? feature.geometry : feature;
  if (!geom || typeof geom !== 'object') return null;
  if (Array.isArray(geom.coordinates)) {
    // A Point's coordinates are [lon, lat]; anything deeper (LineString…)
    // is not a place.
    if (geom.coordinates.length < 2) return null;
    if (typeof geom.coordinates[0] !== 'number' || typeof geom.coordinates[1] !== 'number') return null;
    return { lon: geom.coordinates[0], lat: geom.coordinates[1] };
  }
  const lat = geom.lat;
  const lon = (geom.lon !== undefined) ? geom.lon : geom.lng;
  if (lat === undefined || lon === undefined) return null;
  return { lat: Number(lat), lon: Number(lon) };
}

function poisFromJson(text, opts) {
  let data = null;
  try { data = JSON.parse(text); } catch (_) { return null; }
  let rows = null;
  if (Array.isArray(data)) rows = data;
  else if (data && typeof data === 'object') {
    if (data.type === 'FeatureCollection' && Array.isArray(data.features)) rows = data.features;
    else if (data.type === 'Feature') rows = [data];
    else if (Array.isArray(data.pois)) rows = data.pois;
    else if (data.lat !== undefined || data.geometry) rows = [data];
  }
  if (!rows) return null;
  const pois = [];
  let invalid = 0;
  for (let i = 0; i < rows.length; i++) {
    const feature = rows[i];
    const props = (feature && feature.properties && typeof feature.properties === 'object')
      ? feature.properties : (feature || {});
    const pos = positionOf(feature);
    if (!pos) { invalid++; continue; }
    const type = typeFields(props.pointType || props.type, opts.typeKeys);
    const poi = buildPoi(Object.assign({
      name: props.name || props.title,
      lat: pos.lat,
      lon: pos.lon,
      // A custom label the file carries on its own survives even when the file
      // states no catalog type — it is what the place is CALLED.
      customPointType: props.customPointType,
      note: props.note || props.description || props.desc,
      elev: props.elev !== undefined ? props.elev : props.ele,
    }, type));
    if (poi) pois.push(poi);
    else invalid++;
  }
  return { format: 'geojson', pois, invalid };
}

function poisFromGpx(text, opts) {
  const pois = [];
  let invalid = 0;
  // Both a `<wpt …></wpt>` block and a self-closing `<wpt … />` carry their
  // position as attributes; the body (when present) carries the name.
  const re = /<wpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/wpt\s*>)/gi;
  let m = null;
  while ((m = re.exec(text))) {
    const attrs = m[1] || '';
    const body = m[2] || '';
    const latM = /\blat\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const lonM = /\blon\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!latM || !lonM) { invalid++; continue; }
    const nameM = /<name>([\s\S]*?)<\/name>/i.exec(body);
    const descM = /<desc>([\s\S]*?)<\/desc>/i.exec(body);
    const typeM = /<type>([\s\S]*?)<\/type>/i.exec(body);
    const eleM = /<ele>([\s\S]*?)<\/ele>/i.exec(body);
    const type = typeFields(typeM ? decodeXmlText(typeM[1]) : '', opts.typeKeys);
    const poi = buildPoi(Object.assign({
      name: nameM ? decodeXmlText(nameM[1]) : '',
      lat: Number(latM[1]),
      lon: Number(lonM[1]),
      note: descM ? decodeXmlText(descM[1]) : '',
      elev: eleM ? Number(eleM[1]) : undefined,
    }, type));
    if (poi) pois.push(poi);
    else invalid++;
  }
  return { format: 'gpx', pois, invalid };
}

/**
 * Parse a POI file's text.
 *
 * `opts.typeKeys` is the app's own point-type catalog (js/route-ui-helpers.mjs
 * `POINT_TYPES`); a file type that matches one of those keys is typed, anything
 * else is kept as a custom label.
 *
 * Returns `{ format, pois, invalid, truncated }`:
 *   format    — 'geojson' | 'gpx' | 'unknown'
 *   pois      — validated rows, capped at POI_IMPORT_MAX_ROWS
 *   invalid   — rows in the file that could not be stored
 *   truncated — rows dropped by the cap (so the UI can say so honestly)
 * Never throws.
 */
export function parsePoiText(text, opts) {
  const out = { format: 'unknown', pois: [], invalid: 0, truncated: 0 };
  const src = (typeof text === 'string') ? text : '';
  if (!src.trim()) return out;
  const options = opts || {};
  let parsed = null;
  const head = src.replace(/^\uFEFF/, '').trimStart();
  if (head[0] === '{' || head[0] === '[') parsed = poisFromJson(head, options);
  if (!parsed && /<wpt\b/i.test(src)) parsed = poisFromGpx(src, options);
  if (!parsed) return out;
  out.format = parsed.format;
  out.invalid = parsed.invalid;
  const list = parsed.pois;
  if (list.length > POI_IMPORT_MAX_ROWS) {
    out.truncated = list.length - POI_IMPORT_MAX_ROWS;
    out.pois = list.slice(0, POI_IMPORT_MAX_ROWS);
  } else {
    out.pois = list;
  }
  return out;
}

/**
 * Saved places → GeoJSON FeatureCollection text, one Point per place.
 * Returns null when there is nothing exportable (no rows, or no valid
 * coordinates), so the caller can say so instead of downloading `{features:[]}`.
 */
export function toGeoJson(pois) {
  const list = Array.isArray(pois) ? pois : [];
  const features = [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i] || {};
    const lat = Number(p.lat);
    const lon = Number(p.lon);
    if (!inRange(lat, lon)) continue;
    const properties = {};
    const name = clampText(p.name, MAX_NAME);
    if (name) properties.name = name;
    if (p.pointType) properties.pointType = String(p.pointType).slice(0, MAX_TYPE);
    if (p.customPointType) properties.customPointType = String(p.customPointType).slice(0, MAX_CUSTOM_TYPE);
    if (p.note) properties.note = String(p.note).slice(0, MAX_NOTE);
    if (typeof p.elev === 'number' && Number.isFinite(p.elev)) properties.elev = p.elev;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });
  }
  if (!features.length) return null;
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}
