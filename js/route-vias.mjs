/**
 * route-vias.mjs — the extra points a route line must pass through.
 * ==========================================================================
 *
 * A route is a list of STOP waypoints, but the line between two stops is not
 * forced to be the straight chord: the user can drag it onto the ground they
 * actually mean. Every such point is a VIA of the stop it leaves from —
 * `waypoint.vias = [{ lat, lon }]` — so it rides the waypoint through the
 * existing save/load path instead of inventing a second store.
 *
 * Everything here is pure: the same edits happen in a unit test, and the panel
 * only paints the result. The snap (`js/local-path-snap.mjs`) already follows
 * ways between consecutive points, so a via needs no new routing code — the
 * line just has more points to pass through.
 */

/** A leg is a stop-to-stop span; a user can shape a few of them, not hundreds. */
export const MAX_VIAS_PER_LEG = 8;
/** Bound across the whole route, because vias are persisted with the waypoints. */
export const MAX_VIAS_TOTAL = 40;

const round6 = (n) => Math.round(n * 1e6) / 1e6;

const isNum = (n) => typeof n === 'number' && isFinite(n);

/** A valid coordinate pair, rounded to ~0.1 m. */
function toPoint(src) {
  if (!src) return null;
  const lat = isNum(src.lat) ? src.lat : Number(src.lat);
  const lon = isNum(src.lon) ? src.lon : Number(src.lon);
  if (!isFinite(lat) || !isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat: round6(lat), lon: round6(lon) };
}

/** Persisted vias, cleaned: valid, bounded, no duplicates. */
export function normalizeVias(list, limit) {
  const out = [];
  const cap = isNum(limit) ? Math.max(0, limit) : MAX_VIAS_PER_LEG;
  if (!Array.isArray(list)) return out;
  for (const raw of list) {
    if (out.length >= cap) break;
    const p = toPoint(raw);
    if (!p) continue;
    const last = out[out.length - 1];
    if (last && last.lat === p.lat && last.lon === p.lon) continue;
    out.push(p);
  }
  return out;
}

/** How many vias a route carries, all legs together. */
export function viaCount(waypoints) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  let n = 0;
  for (const wp of wps) n += normalizeVias(wp && wp.vias).length;
  return n;
}

/** A stop that the line must reach (the panel's routing-role test, made safe). */
function isStop(wp, isRouting) {
  if (!wp || !isNum(wp.lat) || !isNum(wp.lon)) return false;
  if (wp.routing === false) return false;
  return typeof isRouting === 'function' ? !!isRouting(wp) : true;
}

/**
 * Every point the painted line must pass through, in order: each stop followed
 * by its own vias. This is exactly the list the snap takes, so a shaped line and
 * a straight one are the same code path.
 */
export function joinPoints(waypoints, isRouting) {
  const out = [];
  const wps = Array.isArray(waypoints) ? waypoints : [];
  for (const wp of wps) {
    if (!isStop(wp, isRouting)) continue;
    out.push([wp.lat, wp.lon]);
    for (const via of normalizeVias(wp.vias)) out.push([via.lat, via.lon]);
  }
  return out;
}

/** The stop index a leg belongs to, from the click's position on the line. */
export function legIndexForPoint(waypoints, point, isRouting) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  if (!point || !isNum(point.lat) || !isNum(point.lon)) return -1;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < wps.length - 1; i++) {
    if (!isStop(wps[i], isRouting)) continue;
    let nextIdx = -1;
    for (let j = i + 1; j < wps.length; j++) {
      if (isStop(wps[j], isRouting)) { nextIdx = j; break; }
    }
    if (nextIdx === -1) break;
    const a = wps[i];
    const b = wps[nextIdx];
    // Distance from the point to the stop-to-stop CHORD, in degrees. Precision
    // does not matter here: it only picks which leg the click belongs to, and
    // both candidates share the vertex they meet at.
    const dx = b.lon - a.lon;
    const dy = b.lat - a.lat;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((point.lon - a.lon) * dx + (point.lat - a.lat) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = a.lon + t * dx;
    const py = a.lat + t * dy;
    const d = (point.lon - px) * (point.lon - px) + (point.lat - py) * (point.lat - py);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Where among the leg's vias a new point belongs (ordered along the chord). */
function orderIndex(vias, start, end, point) {
  const dx = end.lon - start.lon;
  const dy = end.lat - start.lat;
  const len2 = dx * dx + dy * dy;
  const t = (p) => (len2 ? ((p.lon - start.lon) * dx + (p.lat - start.lat) * dy) / len2 : 0);
  const mine = t(point);
  for (let i = 0; i < vias.length; i++) {
    if (mine < t(vias[i])) return i;
  }
  return vias.length;
}

/** Copy the waypoints with ONE leg's vias replaced (never mutates the input). */
function withVias(waypoints, index, vias) {
  const out = [];
  const wps = Array.isArray(waypoints) ? waypoints : [];
  for (let i = 0; i < wps.length; i++) {
    if (i !== index) { out.push(wps[i]); continue; }
    const copy = Object.assign({}, wps[i]);
    if (vias.length) copy.vias = vias;
    else delete copy.vias;
    out.push(copy);
  }
  return out;
}

/** The stop a leg ends at (the next routing stop), or null. */
function legEnd(waypoints, index, isRouting) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  for (let j = index + 1; j < wps.length; j++) {
    if (isStop(wps[j], isRouting)) return wps[j];
  }
  return null;
}

/**
 * Add a via to `index`'s leg at `point`, ordered along that leg.
 *
 * Returns `{ waypoints, added }` — `added` is false when the point is unusable,
 * the leg has no end, or a bound is reached, so the caller can say why instead
 * of redrawing an unchanged line.
 */
export function insertVia(waypoints, index, point, isRouting) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  const p = toPoint(point);
  const start = wps[index];
  const end = legEnd(wps, index, isRouting);
  if (!p || !start || !end) return { waypoints: wps, added: false, reason: 'invalid' };
  if (viaCount(wps) >= MAX_VIAS_TOTAL) return { waypoints: wps, added: false, reason: 'total' };
  const vias = normalizeVias(start.vias);
  if (vias.length >= MAX_VIAS_PER_LEG) return { waypoints: wps, added: false, reason: 'leg' };
  const at = orderIndex(vias, start, end, p);
  const next = vias.slice();
  next.splice(at, 0, p);
  return { waypoints: withVias(wps, index, next), added: true, reason: '' };
}

/** Move one existing via (the drag). */
export function moveVia(waypoints, index, viaIndex, point) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  const p = toPoint(point);
  const start = wps[index];
  if (!p || !start) return { waypoints: wps, moved: false };
  const vias = normalizeVias(start.vias);
  if (viaIndex < 0 || viaIndex >= vias.length) return { waypoints: wps, moved: false };
  vias[viaIndex] = p;
  return { waypoints: withVias(wps, index, vias), moved: true };
}

/** Drop one via (double-tap on its handle). */
export function removeVia(waypoints, index, viaIndex) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  const start = wps[index];
  if (!start) return { waypoints: wps, removed: false };
  const vias = normalizeVias(start.vias);
  if (viaIndex < 0 || viaIndex >= vias.length) return { waypoints: wps, removed: false };
  vias.splice(viaIndex, 1);
  return { waypoints: withVias(wps, index, vias), removed: true };
}

/** Does a route carry any shaped point at all? */
export function hasVias(waypoints) {
  return viaCount(waypoints) > 0;
}
