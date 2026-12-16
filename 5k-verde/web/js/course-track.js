// Pure helpers for course map tracks (browser + tests).
export function geojsonToLatLngs(data) {
  if (!data || typeof data !== 'object') return [];
  const geometry = data.type === 'Feature' ? data.geometry : data;
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  if (geometry.type === 'LineString') {
    return geometry.coordinates
      .filter((c) => Array.isArray(c) && c.length >= 2)
      .map((c) => [Number(c[1]), Number(c[0])])
      .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
  }
  if (geometry.type === 'MultiLineString') {
    return geometry.coordinates.flatMap((line) =>
      (Array.isArray(line) ? line : [])
        .filter((c) => Array.isArray(c) && c.length >= 2)
        .map((c) => [Number(c[1]), Number(c[0])])
        .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))
    );
  }
  return [];
}

export function parseGpxTrack(gpx) {
  const text = String(gpx || '');
  const out = [];
  const tagRe = /<trkpt\b([^>]*)>/g;
  let match;
  while ((match = tagRe.exec(text))) {
    const attrs = match[1];
    const latMatch = /\blat="([^"]+)"/.exec(attrs);
    const lonMatch = /\blon="([^"]+)"/.exec(attrs);
    if (!latMatch || !lonMatch) continue;
    const lat = Number(latMatch[1]);
    const lng = Number(lonMatch[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) out.push([lat, lng]);
  }
  return out;
}

export function decodePolyline(encoded, precision = 5) {
  const text = String(encoded || '');
  const factor = 10 ** precision;
  const out = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const readDelta = () => {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      if (index >= text.length) throw new Error('INVALID_POLYLINE');
      byte = text.charCodeAt(index++) - 63;
      if (byte < 0) throw new Error('INVALID_POLYLINE');
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };
  while (index < text.length) {
    lat += readDelta();
    lng += readDelta();
    out.push([lat / factor, lng / factor]);
  }
  return out;
}
