/**
 * route-shapes.mjs — the arithmetic behind the map's edit toolbar and its
 * distance markers.
 * ==========================================================================
 *
 * Pure functions only: the panel decides what a button means, this module says
 * what the waypoint list becomes. Everything is immutable — a new array comes
 * back, so the panel can keep the old one on its undo stack.
 */

const KM_PER_MILE = 1.609344;

const _rsIsNum = (n) => typeof n === 'number' && isFinite(n);

function pointOf(wp) {
  return (wp && _rsIsNum(wp.lat) && _rsIsNum(wp.lon)) ? [wp.lat, wp.lon] : null;
}

function cloneWaypoint(wp) {
  const out = Object.assign({}, wp);
  if (Array.isArray(wp && wp.vias)) out.vias = wp.vias.map((v) => ({ lat: v.lat, lon: v.lon }));
  return out;
}

/** A routing stop, the same test the panel makes (a saved place is not a stop). */
function stop(wp, isRouting) {
  if (!wp || !_rsIsNum(wp.lat) || !_rsIsNum(wp.lon)) return false;
  if (wp.routing === false) return false;
  return typeof isRouting === 'function' ? !!isRouting(wp) : true;
}

/** Stops only, in order — what a route shape is computed over. */
function stopsOf(waypoints, isRouting) {
  const out = [];
  const wps = Array.isArray(waypoints) ? waypoints : [];
  for (const wp of wps) if (stop(wp, isRouting)) out.push(wp);
  return out;
}

/**
 * Close the loop: walk back to the FIRST stop.
 *
 * Only the stop is appended — the return leg is a leg like any other, and any
 * shaping points the user drops on it are theirs to place.
 */
export function loopBack(waypoints, isRouting) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  const stops = stopsOf(wps, isRouting);
  if (stops.length < 2) return { waypoints: wps, changed: false, reason: 'fewerThanTwo' };
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (_rsIsNum(first.lat) && _rsIsNum(last.lat)
      && Math.abs(first.lat - last.lat) < 1e-9 && Math.abs(first.lon - last.lon) < 1e-9) {
    return { waypoints: wps, changed: false, reason: 'alreadyLoop' };
  }
  const close = cloneWaypoint(first);
  delete close.vias;
  close.name = first.name || 'Start';
  return { waypoints: wps.concat([close]), changed: true, reason: '' };
}

/**
 * Out and back: the same route in reverse, from the last stop to the first.
 *
 * The turnaround stop is NOT repeated (you are already there), and each copied
 * stop keeps no shaping points: those described the way OUT, and walking them
 * backwards would draw the return leg through the wrong side of the valley.
 */
export function outAndBack(waypoints, isRouting) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  const stops = stopsOf(wps, isRouting);
  if (stops.length < 2) return { waypoints: wps, changed: false, reason: 'fewerThanTwo' };
  const back = [];
  for (let i = stops.length - 2; i >= 0; i--) {
    const copy = cloneWaypoint(stops[i]);
    delete copy.vias;
    back.push(copy);
  }
  return { waypoints: wps.concat(back), changed: true, reason: '' };
}

/**
 * Swap the start and the end: the route walked the other way.
 *
 * Stops reverse, and each leg's shaping points reverse WITH their leg, because a
 * via belongs to the leg it sits on — swapping without them would move the line
 * onto the stops but leave its shape behind.
 */
export function swapEnds(waypoints, isRouting) {
  const wps = Array.isArray(waypoints) ? waypoints : [];
  const stops = stopsOf(wps, isRouting);
  if (stops.length < 2) return { waypoints: wps, changed: false, reason: 'fewerThanTwo' };
  const reversed = [];
  for (let i = wps.length - 1; i >= 0; i--) {
    if (!stop(wps[i], isRouting)) continue;
    const copy = cloneWaypoint(wps[i]);
    if (Array.isArray(copy.vias) && copy.vias.length) copy.vias = copy.vias.slice().reverse();
    reversed.push(copy);
  }
  // Non-stop waypoints (saved places shown on the map) keep their place at the
  // end: they are not part of the route, so reversing must not reorder them
  // into it.
  const others = wps.filter((wp) => !stop(wp, isRouting));
  return { waypoints: reversed.concat(others.map(cloneWaypoint)), changed: true, reason: '' };
}

/**
 * A marker at every whole unit along a line: `{ lat, lon, value }`, where
 * `value` is the unit count (1, 2, 3 …) in the user's own unit.
 *
 * `unit` is 'km' or 'mi'; `stepKm` follows it (a mile is 1.609 km), so the
 * markers land on the same numbers the distance readout shows. Bounded by
 * `max` because a 300 km route would otherwise paper the map; the caller can
 * say how dense it wants them.
 */
export function distanceMarkersAlong(latlngs, opts) {
  const o = opts || {};
  const unit = o.unit === 'mi' ? 'mi' : 'km';
  const stepKm = unit === 'mi' ? KM_PER_MILE : 1;
  const max = _rsIsNum(o.max) ? Math.max(0, Math.floor(o.max)) : 60;
  const list = Array.isArray(latlngs) ? latlngs : [];
  const out = [];
  let travelled = 0;
  let next = stepKm;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1];
    const b = list[i];
    const alat = a && (_rsIsNum(a.lat) ? a.lat : a[0]);
    const alon = a && (_rsIsNum(a.lng) ? a.lng : a[1]);
    const blat = b && (_rsIsNum(b.lat) ? b.lat : b[0]);
    const blon = b && (_rsIsNum(b.lng) ? b.lng : b[1]);
    if (![alat, alon, blat, blon].every(_rsIsNum)) continue;
    const seg = haversineKm(alat, alon, blat, blon);
    if (!(seg > 0)) continue;
    while (travelled + seg >= next && out.length < max) {
      const t = (next - travelled) / seg;
      out.push({
        lat: alat + (blat - alat) * t,
        lon: alon + (blon - alon) * t,
        value: Math.round(next / stepKm),
      });
      next += stepKm;
    }
    travelled += seg;
  }
  return out;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const s = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** The user's unit, from the canonical preference when it is present. */
export function distanceUnit(Units) {
  try {
    if (Units && typeof Units.isImperial === 'function' && Units.isImperial()) return 'mi';
  } catch (_) { /* no preference set: metric */ }
  return 'km';
}
