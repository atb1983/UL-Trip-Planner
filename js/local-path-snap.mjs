/**
 * local-path-snap.mjs — route a line along path geometry the app ALREADY has.
 * ==========================================================================
 *
 * A straight line between two waypoints is not a path, but following the real
 * path normally means a routing service. This does it with no request: it
 * treats the OSM ways the local-paths overlay has already downloaded as a graph
 * and runs Dijkstra between the two stops, so the join follows tracks, bike
 * lanes and footways instead of crossing a field.
 *
 * The data is the constraint, not the algorithm: with no downloaded ways there
 * is nothing to follow, and the caller keeps its honest straight line. That is
 * why the results are only as good as the area's coverage.
 *
 * Each end of the line keeps a short STRAIGHT stub from the waypoint to the
 * nearest node: the waypoint is where the user clicked, not a point on a way,
 * and a line that simply starts somewhere else reads as a gap.
 */

const EARTH_R = 6371000;
const toRad = Math.PI / 180;

/** Metres between two `[lat, lon]` points (haversine). */
export function pathDistM(a, b) {
  const dLat = (b[0] - a[0]) * toRad;
  const dLon = (b[1] - a[1]) * toRad;
  const lat1 = a[0] * toRad;
  const lat2 = b[0] * toRad;
  const s = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function nodeKey(lat, lon) {
  return lat.toFixed(5) + ',' + lon.toFixed(5);
}

/**
 * The way geometry near `points` from Overpass-shaped element lists — the ways
 * the app has already downloaded, from a live answer or from storage.
 *
 * `padDeg` is how far outside the points' own box to look; a way that starts
 * inside and leaves is kept, because that is the way a line follows out of the
 * view. Bounded by `maxGeoms` so a long-lived store cannot hand Dijkstra a
 * continent.
 */
export function geomsNearElements(elementLists, points, padDeg, maxGeoms) {
  const pad = Number.isFinite(padDeg) ? padDeg : 0.02;
  const cap = Number.isFinite(maxGeoms) ? maxGeoms : 3000;
  const list = Array.isArray(points) ? points : [];
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const pt of list) {
    if (!pt || typeof pt[0] !== 'number' || typeof pt[1] !== 'number') continue;
    if (pt[0] < minLat) minLat = pt[0];
    if (pt[0] > maxLat) maxLat = pt[0];
    if (pt[1] < minLon) minLon = pt[1];
    if (pt[1] > maxLon) maxLon = pt[1];
  }
  if (!Number.isFinite(minLat) || !Number.isFinite(minLon)) return [];
  minLat -= pad; maxLat += pad; minLon -= pad; maxLon += pad;

  const geoms = [];
  const lists = Array.isArray(elementLists) ? elementLists : [];
  for (const elements of lists) {
    if (!Array.isArray(elements)) continue;
    for (const el of elements) {
      if (geoms.length >= cap) return geoms;
      if (!el || el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
      const g = el.geometry;
      let inside = false;
      for (const q of g) {
        if (q && q.lat >= minLat && q.lat <= maxLat && q.lon >= minLon && q.lon <= maxLon) { inside = true; break; }
      }
      if (!inside) continue;
      const latlngs = [];
      for (const q of g) {
        if (q && typeof q.lat === 'number' && typeof q.lon === 'number') latlngs.push([q.lat, q.lon]);
      }
      if (latlngs.length >= 2) geoms.push(latlngs);
    }
  }
  return geoms;
}

/**
 * Build the walkable graph from a list of ways (`[[[lat,lon], …], …]`).
 *
 * A node is a coordinate; shared coordinates join ways, which is what makes
 * turns possible. Consecutive points of one way are one edge each, weighted by
 * their true length, so the shortest path is the shortest walk.
 *
 * Weight is LENGTH, and that is the quickest answer here — not an oversight.
 * The graph only ever holds the join's path waytypes (`_localPathsQueryFor`:
 * path, footway, track, cycleway, bridleway, steps, pedestrian) plus router
 * answers remembered as `highway=path`, so a road is never an edge that could
 * win on distance. On foot, length is time at a near-constant speed, which is
 * why the shortest walk between two pins is also the quickest road-free one.
 */
export function buildPathGraph(geoms) {
  const nodes = [];
  const nodeIndex = Object.create(null);
  const adj = [];

  function addNode(lat, lon) {
    const key = nodeKey(lat, lon);
    let idx = nodeIndex[key];
    if (idx === undefined) {
      idx = nodes.length;
      nodes.push([lat, lon]);
      nodeIndex[key] = idx;
      adj.push([]);
    }
    return idx;
  }

  for (const g of (Array.isArray(geoms) ? geoms : [])) {
    if (!g || g.length < 2) continue;
    let prev = -1;
    for (const p of g) {
      if (!p || typeof p[0] !== 'number' || typeof p[1] !== 'number') continue;
      const idx = addNode(p[0], p[1]);
      if (prev !== -1 && prev !== idx) {
        const w = pathDistM(nodes[prev], nodes[idx]);
        adj[prev].push({ to: idx, w });
        adj[idx].push({ to: prev, w });
      }
      prev = idx;
    }
  }
  return { nodes, adj };
}

/** The graph node nearest `pt`, or -1 when nothing is within `maxM`. */
export function nearestNode(graph, pt, maxM) {
  let best = -1;
  let bestD = maxM;
  for (let i = 0; i < graph.nodes.length; i++) {
    const d = pathDistM(pt, graph.nodes[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Push onto a binary min-heap of `{ i, d }`. */
function heapPush(heap, item) {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].d <= heap[i].d) break;
    const t = heap[parent]; heap[parent] = heap[i]; heap[i] = t;
    i = parent;
  }
}

/** Pop the smallest `{ i, d }` off the same heap. */
function heapPop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let i = 0;
    for (;;) {
      const left = i * 2 + 1;
      const right = left + 1;
      let min = i;
      if (left < heap.length && heap[left].d < heap[min].d) min = left;
      if (right < heap.length && heap[right].d < heap[min].d) min = right;
      if (min === i) break;
      const t = heap[min]; heap[min] = heap[i]; heap[i] = t;
      i = min;
    }
  }
  return top;
}

/**
 * Shortest walk between two node indices, or null when they are not connected.
 *
 * The frontier is a binary heap, not the linear scan this used to do: a scan is
 * O(frontier) per pop, which is why the node cap had to sit at 5 000 — and a
 * 5 000-node cap is smaller than the path network under any real town at z14,
 * so the snap refused exactly the views a user is most likely to be looking at.
 */
export function shortestWalk(graph, start, goal) {
  const n = graph.nodes.length;
  const dist = new Array(n).fill(Infinity);
  const prev = new Array(n).fill(-1);
  const used = new Array(n).fill(false);
  dist[start] = 0;
  const pq = [{ i: start, d: 0 }];
  while (pq.length) {
    const cur = heapPop(pq);
    const u = cur.i;
    if (used[u]) continue;
    used[u] = true;
    if (u === goal) break;
    for (const edge of graph.adj[u]) {
      const v = edge.to;
      if (used[v]) continue;
      const nd = dist[u] + edge.w;
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; heapPush(pq, { i: v, d: nd }); }
    }
  }
  if (prev[goal] === -1 && start !== goal) return null;
  const path = [];
  let cur = goal;
  let guard = 0;
  while (cur !== -1 && guard++ < n + 5) {
    path.push(graph.nodes[cur]);
    if (cur === start) break;
    cur = prev[cur];
  }
  if (!path.length) return null;
  path.reverse();
  return path;
}

function pushUnique(out, point) {
  if (!point) return;
  const last = out[out.length - 1];
  if (last && last[0] === point[0] && last[1] === point[1]) return;
  out.push(point);
}

/**
 * Follow the ways between each consecutive pair of `points`.
 *
 * Returns `{ path, routed, legs }`: the continuous lat/lng list (or null when
 * there is nothing usable — no graph, too many nodes, or fewer than two points),
 * whether ANY pair actually followed ways, and one `{ routed, path }` entry per
 * consecutive pair so a caller can route JUST the span that failed.
 *
 * `routed` is the part callers must not guess at. A pair whose ends are more
 * than `maxSnapM` from any way — or whose nearest nodes sit in two disconnected
 * pieces of the network — keeps a straight segment. The returned `path` then
 * still spans the stops, so a caller that paints it gets a line either way; but
 * only `routed` says whether that line follows anything, and a UI that reports
 * "via mapped paths" on `path` alone tells the user its straight chord is a
 * path (user report 2026-12-08: a 6 km join drew straight while the stop list
 * said "via mapped paths").
 */
export function snapPointsToWaysReport(geoms, points, opts) {
  const o = opts || {};
  const maxSnapM = Number.isFinite(o.maxSnapM) ? o.maxSnapM : 250;
  // The cap is a guard against a continent-sized store, not a budget for a
  // normal view: a Madrid z14 view's path network is well past 5 000 nodes.
  const maxNodes = Number.isFinite(o.maxNodes) ? o.maxNodes : 40000;
  const none = { path: null, routed: false, legs: [] };
  if (!Array.isArray(points) || points.length < 2) return none;
  if (!Array.isArray(geoms) || !geoms.length) return none;

  const graph = buildPathGraph(geoms);
  if (!graph.nodes.length || graph.nodes.length > maxNodes) return none;

  const out = [];
  const legs = [];
  let followed = false;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    const start = nearestNode(graph, a, maxSnapM);
    const goal = nearestNode(graph, b, maxSnapM);
    const walk = (start !== -1 && goal !== -1) ? shortestWalk(graph, start, goal) : null;
    const leg = [];
    if (walk && walk.length >= 2) {
      // Pin → path, then the path itself, then path → pin.
      followed = true;
      pushUnique(leg, a);
      for (const p of walk) pushUnique(leg, p);
      pushUnique(leg, b);
      legs.push({ routed: true, path: leg });
    } else {
      pushUnique(leg, a);
      pushUnique(leg, b);
      legs.push({ routed: false, path: leg });
    }
    for (const p of leg) pushUnique(out, p);
  }
  // `legs` is what makes a MIXED line legible: `routed` is true when ANY pair
  // followed a way, so a caller that only reads it keeps a straight chord in the
  // middle of a route that claims to follow paths (user report 2026-12-08:
  // "sometimes instead of following the path it draws a straight line"). One
  // entry per consecutive pair, in order, each with its own verdict.
  return out.length >= 2 ? { path: out, routed: followed, legs } : { path: null, routed: false, legs: [] };
}

/**
 * The line only — `snapPointsToWaysReport().path`, for callers that paint the
 * geometry and have no claim to make about it.
 */
export function snapPointsToWays(geoms, points, opts) {
  return snapPointsToWaysReport(geoms, points, opts).path;
}

/**
 * Snap ONE point onto the nearest place on a way.
 *
 * The join above has two ends to walk between; a picked location has none, so
 * the answer is the closest point ON A SEGMENT — not the closest graph node,
 * which can sit hundreds of metres away on the far side of a long way. A pick
 * becomes a waypoint, and a waypoint belongs on the trail the reader tapped
 * beside rather than on the rooftop next door (user request 2026-12-09).
 *
 * Returns `{ lat, lon, distM, snapped }`; the raw point with `snapped: false`
 * when nothing is within `maxSnapM` (default 60 m — the width of a finger's
 * offset at hiking zooms, not a teleport into the trees). The nearest point is
 * CLAMPED to a segment's ends, so a way that stops short never extrapolates.
 */
export function snapPointToWays(geoms, point, opts) {
  const o = opts || {};
  const maxM = Number.isFinite(o.maxSnapM) ? o.maxSnapM : 60;
  const lat = Number(point && point.lat);
  const lon = Number(point && point.lon);
  const raw = { lat: lat, lon: lon, distM: Infinity, snapped: false };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return raw;

  // Local metre plane around the picked point: offsets here are tens of metres,
  // so the equirectangular projection is exact enough and needs no trig per
  // segment. The two scales are WGS84's metres-per-degree at this latitude.
  const latRad = lat * toRad;
  const mPerDegLat = 111132.92 - 559.82 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad);
  const mPerDegLon = 111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad);
  let best = null;
  for (const g of (Array.isArray(geoms) ? geoms : [])) {
    if (!g || g.length < 2) continue;
    for (let i = 0; i < g.length - 1; i++) {
      const a = g[i];
      const b = g[i + 1];
      if (!a || !b) continue;
      const ax = (a[1] - lon) * mPerDegLon;
      const ay = (a[0] - lat) * mPerDegLat;
      const bx = (b[1] - lon) * mPerDegLon;
      const by = (b[0] - lat) * mPerDegLat;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const px = ax + dx * t;
      const py = ay + dy * t;
      const d = Math.sqrt(px * px + py * py);
      if (!best || d < best.distM) {
        best = { lat: a[0] + (b[0] - a[0]) * t, lon: a[1] + (b[1] - a[1]) * t, distM: d };
      }
    }
  }
  if (!best || best.distM > maxM) return raw;
  return { lat: best.lat, lon: best.lon, distM: best.distM, snapped: true };
}
