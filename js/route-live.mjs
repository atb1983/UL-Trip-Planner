/**
 * RouteLive — the ON-ROUTE surface of the full map modal.
 * =======================================================
 *
 * The Trip Route card already knows how far along the trip is, what the next
 * stop is and what the pace looks like; the full-screen map drew the route and
 * the walker's dot but said nothing about any of it, so "follow me on the map"
 * meant reading the card behind the modal. This module is that missing half: a
 * compact HUD that sits over the map and answers the four questions a walker
 * actually asks — how long have I been out, how fast am I going, when do I get
 * there, and which stop is next — plus the ONE action the card offers there:
 * **Registrar** (a check-in).
 *
 * Ownership (no second writers):
 *   - progress / next stop  ← `buildTrailProgress` output, PASSED IN. This file
 *     never re-derives a percentage: the caller (MapPanel) asks the same engine
 *     the card does, so the two surfaces cannot disagree.
 *   - check-ins             ← the caller's `onCheckIn`, which routes to
 *     `WaypointCheckins.checkIn` (the ONE writer). Nothing here touches storage.
 *   - live position         ← `window.TripDialedGps` (`subscribe`, one shared
 *     watch), never a private `navigator.geolocation.watchPosition`.
 *
 * What is pure and what is DOM:
 *   `routeLiveModel` / `routeLiveHudHtml` / `routeLiveCss` are pure (no `window`),
 *   so a Node test can pin the arithmetic and the markup without a browser.
 *   `attachRouteLiveHud` is the only DOM half and takes every dependency as an
 *   argument (root, t, gps, onCenter, onCheckIn), which keeps it testable with a
 *   handful of fake elements.
 */

/** Metres between two {lat, lon} points (haversine, R = 6 371 km). */
export function routeLiveDistanceM(a, b) {
  if (!a || !b) return null;
  var lat1 = Number(a.lat), lon1 = Number(a.lon);
  var lat2 = Number(b.lat), lon2 = Number(b.lon);
  if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return null;
  var R = 6371000;
  var toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad;
  var dLon = (lon2 - lon1) * toRad;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from `a` to `b`, degrees clockwise from north (0–360). */
export function routeLiveBearingDeg(a, b) {
  if (!a || !b) return null;
  var lat1 = Number(a.lat), lon1 = Number(a.lon);
  var lat2 = Number(b.lat), lon2 = Number(b.lon);
  if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return null;
  var toRad = Math.PI / 180;
  var dLon = (lon2 - lon1) * toRad;
  var y = Math.sin(dLon) * Math.cos(lat2 * toRad);
  var x = Math.cos(lat1 * toRad) * Math.sin(lat2 * toRad)
    - Math.sin(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.cos(dLon);
  var deg = Math.atan2(y, x) * 180 / Math.PI;
  return (deg + 360) % 360;
}

/** The eight-sector arrow for a bearing, relative to the way the phone faces
 *  (`headingDeg`, when the device reports one). With no heading the arrow is
 *  the compass direction itself, which is still the honest answer for a map. */
export function routeLiveArrow(bearingDeg, headingDeg) {
  var b = Number(bearingDeg);
  if (!isFinite(b)) return '';
  var h = Number(headingDeg);
  var rel = isFinite(h) ? ((b - h) % 360 + 360) % 360 : ((b % 360) + 360) % 360;
  var sectors = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  return sectors[Math.round(rel / 45) % 8];
}

function _num(v) {
  var n = Number(v);
  return isFinite(n) ? n : null;
}

/**
 * The on-route model — everything the HUD prints, derived once.
 *
 * `progress` is `buildTrailProgress(...)` output (the ONE progress engine).
 * A caller that cannot supply it gets `{ ok: false }` and the HUD says it is
 * waiting, instead of a HUD that invents a remaining distance.
 *
 * @param {Object} input
 * @param {Array}  input.waypoints     the route's stops (for the next stop's coords)
 * @param {Object} input.progress      buildTrailProgress result
 * @param {Object} [input.userPos]     { lat, lon, accuracyM } — null without a fix
 * @param {number} [input.headingDeg]  device heading, so the arrow is relative
 * @param {number} [input.nowMs]
 * @param {number} [input.tripStartMs] when the trip started (elapsed clock)
 * @param {number} [input.planKm]      the route's planned distance
 * @param {number} [input.planMin]     the plan's expected moving minutes
 * @returns {Object} model
 */
export function routeLiveModel(input) {
  var src = input || {};
  var now = _num(src.nowMs);
  if (now == null) now = Date.now();
  var prog = src.progress || null;
  var wps = Array.isArray(src.waypoints) ? src.waypoints : [];
  var pos = (src.userPos && _num(src.userPos.lat) != null && _num(src.userPos.lon) != null)
    ? src.userPos : null;

  var out = {
    ok: false,
    now: now,
    next: null,
    toNextM: null,
    bearingDeg: null,
    arrow: '',
    total: 0,
    checked: 0,
    complete: false,
    remainingKm: null,
    remainingMin: null,
    stops: [],
    lastDone: -1,
    elapsedMs: null,
    paceKph: null,
    paceFrom: null,
    etaMs: null,
    hasFix: !!pos
  };
  if (!prog || prog.ok !== true) return out;

  out.ok = true;
  out.total = _num(prog.total) || 0;
  out.checked = _num(prog.completedCount) || 0;
  out.complete = prog.complete === true;
  out.remainingKm = _num(prog.remainingKm);

  var nxt = prog.next || null;
  if (nxt) {
    var idx = _num(nxt.index);
    var wp = (idx != null && wps[idx]) ? wps[idx] : {};
    var lat = _num(nxt.lat);
    var lon = _num(nxt.lon);
    if (lat == null) lat = _num(wp.lat);
    if (lon == null) lon = _num(wp.lon);
    out.next = {
      index: idx,
      name: String(nxt.name || ''),
      role: String(nxt.role || 'stop'),
      lat: lat,
      lon: lon
    };
    if (pos && lat != null && lon != null) {
      var dM = routeLiveDistanceM(pos, { lat: lat, lon: lon });
      if (dM != null) out.toNextM = Math.round(dM);
      var bear = routeLiveBearingDeg(pos, { lat: lat, lon: lon });
      if (bear != null) {
        out.bearingDeg = Math.round(bear);
        out.arrow = routeLiveArrow(bear, src.headingDeg);
      }
    }
  }

  // ── The walk's order, stated once ───────────────────────────────────
  // The stop list is the SAME list the trip card draws, in the same order and
  // with the same three states — done · current · ahead — and every one of them
  // is read off `buildTrailProgress` (`visitedIds` + `next`), which is the one
  // engine both surfaces ask. The caller supplies the ids/names because the ID
  // RULE (`WaypointCheckins.waypointId`) belongs to the check-in store; this
  // module never invents a second one.
  out.stops = [];
  out.lastDone = -1;
  if (Array.isArray(src.stopIds) && src.stopIds.length) {
    var visitedIds = Array.isArray(prog.visitedIds) ? prog.visitedIds.map(String) : [];
    var nextIdx = out.next ? out.next.index : null;
    for (var si = 0; si < src.stopIds.length; si++) {
      var sid = src.stopIds[si] == null ? '' : String(src.stopIds[si]);
      var doneS = sid !== '' && visitedIds.indexOf(sid) !== -1;
      var curS = !doneS && nextIdx != null && si === Number(nextIdx);
      out.stops.push({
        index: si,
        id: sid,
        name: String((Array.isArray(src.stopNames) && src.stopNames[si]) || ''),
        state: doneS ? 'done' : (curS ? 'current' : 'ahead'),
        locked: !doneS && !curS
      });
      if (doneS) out.lastDone = si;
    }
  }

  var start = _num(src.tripStartMs);
  if (start == null) start = _num(src.since);
  if (start != null && start > 0 && now >= start) out.elapsedMs = now - start;

  // Pace answers "how fast am I going NOW". The caller's `paceKph` WINS when it
  // states one: `GpsTrail.currentPaceKph` is the single owner of that number
  // (a 3-minute window), and it is what the footer GPS popover shows. The HUD's
  // own track below is a session AVERAGE, so after a 20-minute stop it still
  // claimed the morning's speed while the popover said "Stopped" — two paces for
  // one walk. The average survives only as the fallback for a host whose
  // GpsTrail has not loaded (and for the trip's check-in rate).
  // `null` means NOT MEASURED, and `_num(null)` is 0 — treating the two alike
  // would print "Stopped" for a walk just starting and, worse, drop the ETA
  // (the plan pace only covers an unknown pace, not a measured zero).
  var givenPace = (src.paceKph === null || src.paceKph === undefined || src.paceKph === '')
    ? null : _num(src.paceKph);
  if (givenPace != null && givenPace >= 0) {
    out.paceKph = givenPace;
    out.paceFrom = 'gps';
  }
  var walkedM = _num(src.walkedM);
  var walkedMs = _num(src.walkedMs);
  if (out.paceKph == null && walkedM != null && walkedMs != null && walkedM >= 20 && walkedMs >= 60000) {
    out.paceKph = (walkedM / 1000) / (walkedMs / 3600000);
    out.paceFrom = 'track';
  }
  var doneKm = _num(prog.doneKm);
  if (out.paceKph == null && out.elapsedMs != null && out.elapsedMs >= 60000
      && doneKm != null && doneKm > 0) {
    out.paceKph = doneKm / (out.elapsedMs / 3600000);
    out.paceFrom = 'checkins';
  }
  var planKm = _num(src.planKm);
  var planMin = _num(src.planMin);
  var planPace = (planKm != null && planKm > 0 && planMin != null && planMin > 0)
    ? planKm / (planMin / 60) : null;
  var pace = (out.paceKph != null && out.paceKph > 0) ? out.paceKph : planPace;
  if (pace != null && pace > 0 && out.remainingKm != null) {
    out.remainingMin = Math.round((out.remainingKm / pace) * 60);
    out.etaMs = now + out.remainingMin * 60000;
  }
  return out;
}

/**
 * The trip clock: "32 min", "1 h 05 min". Minutes are SPELLED OUT here because
 * this HUD also prints METRES as "m" — "En marcha 32 m" next to "Quedan
 * 6,8 km" read as 32 metres (screenshot).
 */
export function routeLiveElapsedLabel(ms) {
  var n = Number(ms);
  if (!isFinite(n) || n < 0) return '';
  var min = Math.floor(n / 60000);
  if (min < 1) return '1 min';   // just set off: "0 min" reads like a failure
  if (min < 60) return min + ' min';
  var h = Math.floor(min / 60);
  var m = min % 60;
  return m ? (h + ' h ' + (m < 10 ? '0' : '') + m + ' min') : (h + ' h');
}

/** "1 h 22 m" / "48 m" — the duration wording the trip card already uses. */
export function routeLiveDurationLabel(ms) {
  var n = Number(ms);
  if (!isFinite(n) || n < 0) return '';
  var min = Math.round(n / 60000);
  if (min < 60) return min + ' m';
  var h = Math.floor(min / 60);
  var m = min % 60;
  return m ? (h + ' h ' + m + ' m') : (h + ' h');
}

/** Distance wording: metres under a kilometre, one decimal above it. */
export function routeLiveDistanceLabel(m) {
  var n = Number(m);
  if (!isFinite(n) || n < 0) return '';
  // Round to the METRE first, then pick the unit: 999.6 m used to print as
  // "1000 m" — a kilometre dressed as metres — because the unit was chosen from
  // the unrounded number.
  if (Math.round(n) < 1000) return Math.round(n) + ' m';
  return (Math.round(n / 100) / 10).toFixed(1).replace('.', ',') + ' km';
}

/** Clock label for an instant (the ETA). Empty when the model has none. */
export function routeLiveClockLabel(ms) {
  var n = Number(ms);
  if (!isFinite(n) || n <= 0) return '';
  var d = new Date(n);
  var h = d.getHours();
  var m = d.getMinutes();
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

var _CSS = ''
  // The host overlays the MAP ONLY (the caller mounts it inside the map
  // container), never the strip beneath it: the elevation profile and the route
  // details share the bottom of the panel, and a HUD pinned to the panel covered
  // them (user report: "are overlapping"). z-index sits above Leaflet's panes
  // (≤1000) inside the map's own stacking context, and the whole host scrolls
  // when the stop list is long, so a short phone map never hides a button.
  + '.rl-host{position:absolute;left:0;right:0;bottom:22px;z-index:1100;pointer-events:none;padding:0 10px 10px;'
  + 'max-height:calc(100% - 22px);overflow-y:auto;overscroll-behavior:contain}'
  + '.rl-hud{pointer-events:auto;max-width:560px;margin:0 auto;max-height:none;border-radius:14px;border:1px solid rgba(255,255,255,0.14);'
  + 'background:rgba(15,23,42,0.92);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);'
  + 'box-shadow:0 10px 30px rgba(0,0,0,0.45);padding:9px 10px;color:var(--text-primary,#f8fafc);'
  + 'font-family:inherit;display:flex;flex-direction:column;gap:7px}'
  + '.rl-hud{will-change:transform}'
  // ── The top row: four numbers, then the map controls ──────────────────────
  // Read at arm's length mid-walk, so it is ONE line. The numbers share the
  // width as a single 4-column grid (equal columns; tabular figures, so the
  // ticking timer cannot shift its neighbours), and the actions sit behind a
  // hairline divider on the right. The old flex row sized each stat to its own
  // label, so the four values landed unevenly and the label column of every
  // stat pushed the two buttons further off the end as the translations grew.
  + '.rl-top{display:flex;align-items:center;gap:6px}'
  + '.rl-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));column-gap:6px;'
  + 'align-items:center;flex:1 1 auto;min-width:0}'
  // Controls: one cluster, divided from the numbers, so the eye reads
  // "where I am" then "what I can press".
  + '.rl-actions{display:flex;align-items:center;gap:2px;flex:0 0 auto;padding-left:8px;'
  + 'border-left:1px solid rgba(255,255,255,0.1)}'
  + '.rl-collapse{flex:0 0 auto;min-width:28px;min-height:24px;display:inline-flex;align-items:center;'
  + 'justify-content:center;border:0;border-radius:8px;background:transparent;cursor:pointer;'
  + 'font-family:inherit;font-size:12px;line-height:1;color:var(--text-secondary,#94a3b8);opacity:0.8}'
  + '.rl-collapse:hover{opacity:1;color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.07)}'
  + '.rl-collapse:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;opacity:1}'
  + '.rl-follow:hover{color:var(--text-primary,#f8fafc)}'
  // Collapsed: the four numbers stay; the list, the places and the status line go.
  + '.rl-hud[data-rl-collapsed="1"] .rl-stops,'
  + '.rl-hud[data-rl-collapsed="1"] .rl-pois,'
  + '.rl-hud[data-rl-collapsed="1"] .rl-status,'
  + '.rl-hud[data-rl-collapsed="1"] [data-rl-undo]{display:none}'
  // Collapsed there is nothing under the numbers, so the card sheds the padding
  // it keeps for the list.
  + '.rl-hud[data-rl-collapsed="1"]{padding:6px 8px;gap:0}'
  + '.rl-stat{display:flex;flex-direction:column;gap:1px;min-width:0;line-height:1.1;align-items:center;text-align:center}'
  + '.rl-k{font-size:8px;font-weight:800;letter-spacing:0.45px;text-transform:uppercase;'
  + 'color:var(--text-tertiary,#64748b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center;width:100%}'
  + '.rl-v{font-size:12.5px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;'
  + 'font-variant-numeric:tabular-nums;letter-spacing:-0.01em;overflow:hidden;text-overflow:ellipsis;text-align:center;width:100%}'
  + '.rl-follow{flex:0 0 auto;min-height:24px;min-width:44px;padding:0 8px;border-radius:8px;cursor:pointer;'
  + 'font-family:inherit;font-size:11px;font-weight:800;display:inline-flex;align-items:center;gap:5px;'
  + 'border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.14);color:#67e8f9}'
  + '.rl-follow[aria-pressed="true"]{background:rgba(6,182,212,0.34);color:#fff;border-color:rgba(6,182,212,0.75)}'
  + '.rl-follow:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // The CURRENT row IS the card (see routeLiveHudHtml): tinted, with the
  // direction arrow where a row number would be. There is no second "next stop"
  // block above the list — that was the same stop, drawn twice.
  + '.rl-stop--current{background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.38);padding:6px 8px;margin:2px 0}'
  + '.rl-stop--current .rl-stop-name{font-size:12.5px;color:var(--text-primary,#f8fafc)}'
  + '.rl-stop-idx--arrow{width:20px;height:20px;font-size:13px;line-height:1;background:rgba(6,182,212,0.26);color:#a5f3fc}'
  // ONE take-back for the walk, under the list it corrects.
  + '.rl-undo{align-self:flex-start;min-height:36px;padding:0 10px;border-radius:8px;cursor:pointer;font-family:inherit;'
  + 'font-size:10.5px;font-weight:800;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);'
  + 'color:var(--text-secondary,#94a3b8)}'
  + '.rl-undo:hover{color:var(--text-primary,#f8fafc)}'
  + '.rl-undo:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.rl-undo[disabled]{opacity:0.4;cursor:not-allowed}'
  + '.rl-stops{display:flex;flex-direction:column;gap:4px;max-height:38vh;overflow-y:auto}'
  + '.rl-stop{display:grid;grid-template-columns:20px minmax(0,1fr) auto auto;align-items:center;gap:8px;'
  + 'padding:4px 2px;border-radius:8px}'
  + '.rl-stop-idx{width:18px;height:18px;border-radius:50%;display:flex;align-items:center;justify-content:center;'
  + 'font-size:9px;font-weight:900;font-family:Sora,sans-serif;background:rgba(255,255,255,0.08);color:var(--text-secondary,#94a3b8)}'
  + '.rl-stop--done .rl-stop-idx{background:rgba(16,185,129,0.22);color:#a7f3d0}'
  + '.rl-stop--current .rl-stop-idx{background:rgba(6,182,212,0.26);color:#a5f3fc}'
  + '.rl-stop-name{font-size:11.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.rl-stop--ahead .rl-stop-name{color:var(--text-tertiary,#64748b);font-weight:600}'
  // ONE cell for the state and the distance. The row used to emit them as two
  // siblings of a two-track grid, so the current row — which also carries its
  // action — held five items in four tracks and the button wrapped onto a
  // second line, orphaned under the row (user report, screenshot).
  + '.rl-stop-meta{display:flex;align-items:baseline;gap:6px;justify-self:end;min-width:0;overflow:hidden}'
  + '.rl-stop-state{font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap}'
  + '.rl-stop--done .rl-stop-state{color:var(--success,#10b981)}'
  + '.rl-stop--current .rl-stop-state{color:var(--accent,#06b6d4)}'
  + '.rl-stop-km{font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8);white-space:nowrap}'
  + '.rl-stop-btn,.rl-stop-undo{min-height:36px;padding:0 10px;border-radius:8px;cursor:pointer;font-family:inherit;'
  + 'font-size:10.5px;font-weight:800;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);'
  + 'color:var(--text-primary,#f8fafc)}'
  + '.rl-stop-btn{background:rgba(16,185,129,0.2);color:#a7f3d0;border-color:rgba(16,185,129,0.35)}'
  + '.rl-stop-btn:focus-visible,.rl-stop-undo:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // ONE LINE, ALWAYS (user request: "try to fix them all in 1 line if it's
  // possible"). Chips no longer wrap, so a long name is truncated inside its own
  // chip instead of pushing the row onto a second line under the map. The name
  // keeps a floor so a chip cannot shrink into an unreadable stub; when three
  // chips plus "See all" still cannot fit, the HUD paints two instead (see
  // paintPois) — one line either way.
  + '.rl-pois{display:flex;flex-wrap:nowrap;gap:6px;min-width:0;overflow:hidden}'
  // Places hold their intrinsic width, so the row can be MEASURED (a shrinkable
  // child never overflows, and an overflowing row is the only honest signal that
  // three chips do not fit). When it does overflow, the HUD paints two and marks
  // the row tight, and only then do the chips share the line by ellipsising.
  + '.rl-poi{flex:0 0 auto;min-width:0}'
  + '.rl-pois[data-rl-pois-tight="1"] .rl-poi{flex:0 1 auto}'
  // A place beside the route wears the tint of its canonical point type (the
  // same one its map pin wears). Route stops are NOT chips — they hold a row
  // in the ordered list above, which owns their state and their action.
  + '.rl-poi{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 10px;border-radius:9px;'
  + 'cursor:pointer;font-family:inherit;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);'
  + 'border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);max-width:100%}'
  + '.rl-poi-ico{display:inline-flex;align-items:center;color:var(--rl-tint,#cbd5e1);flex:0 0 auto}'
  + '.rl-poi-ico svg{display:block}'
  + '.rl-poi-name{flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}'
  + '.rl-poi-dist{flex:0 0 auto;font-size:10px;font-weight:800;color:var(--rl-tint,#94a3b8);opacity:0.9}'
  + '.rl-poi:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // The "See all" chip is the row's action, not another place: it never
  // shrinks, so the places give up the width first.
  + '.rl-pois[data-rl-pois-tight="1"] .rl-poi--more{flex:0 0 auto}'
  + '.rl-poi--more{flex:0 0 auto;color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.35);background:rgba(6,182,212,0.08);font-weight:800}'
  + '.rl-status{margin:0;font-size:10.5px;color:var(--text-secondary,#94a3b8);min-height:0}'
  + '.rl-status:empty{display:none}'
  // The host lives INSIDE the map now, so the sidebar clamp it used to dodge is
  // unnecessary: `left/right:0` are the map's own edges.
  // The 22px bottom offset keeps Leaflet's attribution line readable under the
  // HUD instead of hidden behind it.
  // A phone map is mostly map. Below ~430px the Follow button drops its word —
  // its accessible name is unchanged, the aria-label carries it, and the ◎ glyph
  // keeps it legible — which hands the four numbers the width they need instead
  // of squeezing two of them into ellipses.
  + '@media (max-width:430px){'
  + '.rl-stats{column-gap:6px}'
  + '.rl-k{font-size:7.5px;letter-spacing:0.3px}'
  + '.rl-v{font-size:12px}'
  + '.rl-actions{padding-left:6px}'
  + '.rl-follow{width:44px;padding:0;justify-content:center}'
  + '.rl-follow [data-rl-follow-lbl]{display:none}}'
  + '@media (prefers-reduced-motion: reduce){.rl-hud{transition:none}}';

export function routeLiveCss() { return _CSS; }

/** i18n lookup + `{var}` substitution.
 *
 * The panel's `_t(key, fallback)` states the translated STRING; it has no
 * variable channel, so a template like `Registrar en {name}` used to reach the
 * DOM with the brace still in it (user report: the place buttons all read
 * "Registrar en {name}"). Interpolation happens HERE, after the lookup, so both
 * a two-argument lookup and a three-argument one produce the same text. */
function _fmt(t, key, fallback, vars) {
  var s = '';
  try { s = t(key, fallback); } catch (_) { s = ''; }
  if (s == null || s === '') s = fallback == null ? '' : String(fallback);
  s = String(s);
  if (vars) {
    Object.keys(vars).forEach(function (k) {
      s = s.split('{' + k + '}').join(String(vars[k] == null ? '' : vars[k]));
    });
  }
  return s;
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * The HUD's markup. Every value is filled later by `attachRouteLiveHud` through
 * `data-rl-*` hooks, so a repaint of the model is a text write, never an
 * `innerHTML` rebuild that would drop focus from the Registrar button.
 */
export function routeLiveHudHtml(t) {
  var tt = typeof t === 'function' ? t : function (_k, fb) { return fb == null ? '' : String(fb); };
  return '<div class="rl-hud" data-rl-hud data-rl-collapsed="0">'
    + '<div class="rl-top">'
    + '<div class="rl-stats">'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.elapsed', 'Out for')) + '</span>'
    + '<span class="rl-v" data-rl-elapsed>--</span></span>'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.pace', 'Pace')) + '</span>'
    + '<span class="rl-v" data-rl-pace>--</span></span>'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.eta', 'Arrival')) + '</span>'
    + '<span class="rl-v" data-rl-eta>--</span></span>'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.remaining', 'Left')) + '</span>'
    + '<span class="rl-v" data-rl-remaining>--</span></span>'
    + '</div>'
    // The controls read as ONE cluster behind a hairline divider, so the numbers
    // and the actions are two groups rather than five items in a row.
    + '<div class="rl-actions">'
    + '<button type="button" class="rl-follow" data-rl-follow aria-pressed="false"'
    + ' aria-label="' + _esc(tt('at.routeLive.followAria', 'Follow my position on the map')) + '">'
    + '<span aria-hidden="true">◎</span> <span data-rl-follow-lbl>'
    + _esc(tt('at.routeLive.follow', 'Follow')) + '</span></button>'
    // COLLAPSE / EXPAND: a live map on a phone is mostly map, and the numbers a
    // walker checks mid-stride are the four at the top. Collapsed keeps that row
    // and drops the list, the places and the status line.
    + '<button type="button" class="rl-collapse" data-rl-collapse aria-expanded="true" aria-label="'
    + _esc(tt('at.routeLive.collapse', 'Hide details')) + '">'
    + '<span aria-hidden="true" data-rl-collapse-ico>\u25be</span></button>'
    + '</div>'
    + '</div>'
    // THE WALK'S ORDER, and the only place a stop is drawn. This HUD used to
    // repeat the current stop: a "next stop" card above the list said
    // "Ciudadreal · 832 m · Registrar" and row 1 of the list said the same thing
    // with a second Registrar beside it (user report: "are refering to the same
    // one … we only need 1 … we show the current, on our way to X, and we are
    // able to say I'm here!, so we move to the next one".) The current ROW is
    // now that card — direction arrow, distance, arrival, one action — and
    // checking in moves the highlight to the next row.
    + '<div class="rl-stops" data-rl-stops role="list" aria-label="'
    + _esc(tt('at.routeLive.stopsAria', 'Stops in order')) + '"></div>'
    // ONE take-back for the whole walk (the last record, stop or place), beside
    // the list it corrects rather than beside the stop it happens to undo.
    + '<button type="button" class="rl-undo rl-undo--list" data-rl-undo hidden'
    + ' aria-label="' + _esc(tt('at.routeLive.undoAria', 'Take back the last check-in')) + '">'
    + _esc(tt('at.routeLive.undo', 'Take back')) + '</button>'
    + '<div class="rl-pois" data-rl-pois hidden></div>'
    + '<p class="rl-status" data-rl-status role="status" aria-live="polite"></p>'
    + '</div>';
}

/**
 * The walker's pace RIGHT NOW — `GpsTrail.currentPaceKph`, the one owner of that
 * number (a 3-minute window over the recorded fixes, 0 when standing still).
 * `null` means "not measured", never "zero": the HUD falls back to its own
 * track average, and to "--" when that has nothing either.
 */
function _livePaceKph() {
  try {
    if (typeof window === 'undefined') return null;
    var GT = window.GpsTrail;
    if (!GT || typeof GT.currentPaceKph !== 'function') return null;
    var kph = GT.currentPaceKph();
    return (typeof kph === 'number' && isFinite(kph)) ? kph : null;
  } catch (_) { return null; }
}

// How long an action result ("✓ Checked in") holds the HUD's status line before
// the line goes back to stating the walk's own condition.
var STATUS_HOLD_MS = 6000;

function _injectCss(doc) {
  try {
    if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
    if (doc.querySelector && doc.querySelector('style[data-rl-css]')) return;
    var st = doc.createElement('style');
    st.setAttribute('data-rl-css', '1');
    st.textContent = routeLiveCss();
    doc.head.appendChild(st);
  } catch (_) { /* a document without a head keeps the panel's own CSS */ }
}

/**
 * Mount the HUD over the map.
 *
 * @param {Object}   opts
 * @param {Element}  opts.root        container the HUD is written into
 * @param {Function} [opts.t]         i18n lookup (key, fallback)
 * @param {Function} [opts.getState]  returns { waypoints, progress, since,
 *                                    tripStartMs, planKm, planMin, pois }
 * @param {Object}   [opts.gps]       TripDialedGps seam (subscribe/start)
 * @param {Function} [opts.onCenter]  centre the map on { lat, lon }
 * @param {Function} [opts.onCheckIn] perform a check-in for a target
 *                                    ({ kind:'stop', index } | { kind:'poi', ... })
 * @param {Function} [opts.now]       clock injection for tests
 */
export function attachRouteLiveHud(opts) {
  var o = opts || {};
  var root = o.root;
  if (!root || typeof root.querySelector !== 'function') return null;
  var t = typeof o.t === 'function' ? o.t : function (_k, fb) { return fb == null ? '' : String(fb); };
  var getState = typeof o.getState === 'function' ? o.getState : function () { return {}; };
  var now = typeof o.now === 'function' ? o.now : function () { return Date.now(); };

  var doc = o.document || (typeof document !== 'undefined' ? document : null);
  _injectCss(doc);
  try { root.innerHTML = routeLiveHudHtml(t); } catch (_) { return null; }

  var q = function (sel) { return root.querySelector(sel); };
  var elElapsed = q('[data-rl-elapsed]');
  var elPace = q('[data-rl-pace]');
  var elEta = q('[data-rl-eta]');
  var elRemain = q('[data-rl-remaining]');
  var elFollow = q('[data-rl-follow]');
  var elFollowLbl = q('[data-rl-follow-lbl]');
  var elUndo = q('[data-rl-undo]');
  var elHud = q('[data-rl-hud]') || root;
  var elCollapse = q('[data-rl-collapse]');
  var elPois = q('[data-rl-pois]');
  var elStops = q('[data-rl-stops]');
  var elStatus = q('[data-rl-status]');

  var pos = null;
  var heading = null;
  var follow = false;
  // Live pace bookkeeping (see routeLiveModel): the distance between successive
  // fixes and when the first of them arrived. Kept here because only this half
  // sees the fixes as they land.
  var trackM = 0;
  var trackStartMs = null;
  var lastFix = null;
  var wakeSentinel = null;
  var timer = null;
  var unsub = null;
  var model = null;

  // ── Layout preference: where the card sits, and whether it is folded ──
  // A view preference, not app data: it belongs to the person looking at the
  // map, survives a reload, and is stored through the ONE preference seam
  // (`TripDialedStorage`, namespaced) when it is present. `x` is a FRACTION of
  // the card's legal travel (-1 = hard left, 0 = centred, 1 = hard right), so a
  // phone, a tablet and a wide desktop all keep the same intent.
  var HUD_LAYOUT_KEY = 'routeHudLayout';
  var layout = { x: 0, collapsed: false };

  function _layoutStore() {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage) return window.TripDialedStorage;
    } catch (_) {}
    return null;
  }
  function _loadLayout() {
    try {
      var store = _layoutStore();
      var saved = store && typeof store.get === 'function' ? store.get(HUD_LAYOUT_KEY, null) : null;
      if (!saved && typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(HUD_LAYOUT_KEY);
        saved = raw ? JSON.parse(raw) : null;
      }
      if (saved && typeof saved === 'object') {
        if (typeof saved.x === 'number' && isFinite(saved.x)) layout.x = Math.max(-1, Math.min(1, saved.x));
        layout.collapsed = saved.collapsed === true;
      }
    } catch (_) { /* a broken preference is not a broken map */ }
  }
  function _saveLayout() {
    var v = { x: Math.round(layout.x * 1000) / 1000, collapsed: layout.collapsed === true };
    try {
      var store = _layoutStore();
      if (store && typeof store.set === 'function') { store.set(HUD_LAYOUT_KEY, v); return; }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(HUD_LAYOUT_KEY, JSON.stringify(v));
      }
    } catch (_) {}
  }
  /** How far the card may travel each way, in px (it is centred by `margin:auto`). */
  function _maxShift() {
    try {
      var hostW = Number(root && (root.clientWidth || root.offsetWidth)) || 0;
      var cardW = Number(elHud && (elHud.offsetWidth || elHud.clientWidth)) || 0;
      if (!hostW || !cardW) return 0;
      return Math.max(0, (hostW - cardW) / 2);
    } catch (_) { return 0; }
  }
  function _applyLayout() {
    if (elHud) {
      var px = Math.round(layout.x * _maxShift());
      try { if (elHud.style) elHud.style.transform = 'translateX(' + px + 'px)'; } catch (_) {}
      // Attribute, not a class: the state is asserted by tests and read by CSS,
      // and both are happy without a DOM live-region of inline styles.
      setAttr(elHud, 'data-rl-collapsed', layout.collapsed ? '1' : '0');
    }
    if (elCollapse) {
      setAttr(elCollapse, 'aria-expanded', layout.collapsed ? 'false' : 'true');
      setAttr(elCollapse, 'aria-label', layout.collapsed
        ? t('at.routeLive.expand', 'Show details')
        : t('at.routeLive.collapse', 'Hide details'));
      var ico = (typeof elCollapse.querySelector === 'function') ? elCollapse.querySelector('[data-rl-collapse-ico]') : null;
      setText(ico, layout.collapsed ? '\u25b8' : '\u25be');
    }
  }
  // When the last ACTION result ("✓ Checked in", a failed press) was put on the
  // status line. The line is also where the walk states its own condition —
  // "Waiting for a GPS fix…", "every stop checked in", "no route" — so an action
  // message holds it for a moment and then yields.
  var statusAt = 0;

  function setText(el, txt) {
    if (el && 'textContent' in el) el.textContent = String(txt == null ? '' : txt);
  }
  function setAttr(el, name, val) {
    if (el && typeof el.setAttribute === 'function') el.setAttribute(name, String(val));
  }
  function setHidden(el, hidden) {
    if (!el) return;
    if ('hidden' in el) el.hidden = !!hidden;
    else setAttr(el, 'hidden', hidden ? '1' : '');
  }
  function setDisabled(el, disabled) {
    if (!el) return;
    if ('disabled' in el) el.disabled = !!disabled;
    setAttr(el, 'aria-disabled', disabled ? 'true' : 'false');
  }

  async function _requestWake() {
    try {
      if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
      wakeSentinel = await navigator.wakeLock.request('screen');
    } catch (_) { wakeSentinel = null; }
  }
  function _releaseWake() {
    try { if (wakeSentinel && typeof wakeSentinel.release === 'function') wakeSentinel.release(); } catch (_) {}
    wakeSentinel = null;
  }

  function render() {
    var state = getState() || {};
    var input = {
      waypoints: state.waypoints,
      progress: state.progress,
      userPos: pos || state.userPos || null,
      headingDeg: heading,
      nowMs: now(),
      tripStartMs: state.tripStartMs,
      since: state.since,
      planKm: state.planKm,
      planMin: state.planMin,
      // The ORDER: ids/names resolved by the caller through the check-in store.
      stopIds: state.stopIds,
      stopNames: state.stopNames,
      // The ONE pace (GpsTrail's window), so this HUD and the footer popover
      // cannot state two speeds for the same walk.
      paceKph: _livePaceKph(),
      walkedM: trackM,
      walkedMs: (trackStartMs != null && trackM > 0) ? (now() - trackStartMs) : null
    };
    model = routeLiveModel(input);

    setText(elElapsed, model.elapsedMs != null ? routeLiveElapsedLabel(model.elapsedMs) : '--');
    setText(elPace, model.paceKph === 0
      ? t('shell.gps.stopped', 'Stopped')
      : (model.paceKph != null
        ? (Math.round(model.paceKph * 10) / 10).toFixed(1).replace('.', ',') + ' km/h' : '--'));
    if (elPace) setAttr(elPace, 'data-rl-pace-src', model.paceFrom || '');
    setText(elEta, model.etaMs ? routeLiveClockLabel(model.etaMs) : '--');
    setText(elRemain, model.remainingKm != null
      ? (String(model.remainingKm).replace('.', ',') + ' km') : '--');

    // The status line states ONE thing at a time. An action result holds it
    // briefly (STATUS_HOLD_MS), then the walk's own condition takes over: without
    // that expiry the first press froze the line forever, so the GPS-waiting
    // hint, the "every stop checked in" note and the no-route warning could never
    // appear again on that mount.
    if (elStatus) {
      if (elStatus.textContent && statusAt && (now() - statusAt) > STATUS_HOLD_MS) {
        setText(elStatus, '');
        statusAt = 0;
      }
      if (!elStatus.textContent) {
        setText(elStatus, model.ok
          ? (model.complete ? t('at.routeLive.complete', 'All stops checked in — tap a place to log it too')
            : (model.hasFix ? '' : t('at.routeLive.noFix', 'Waiting for a GPS fix…')))
          : t('at.routeLive.noRoute', 'No route loaded for this trip'));
      }
    }

    // Nearby places the caller handed over: each one is check-in-able, which is
    // what makes a POI or a resupply stop a logged stop and not just a pin.
    // THE WALK'S ORDER (user request: "show the waypoints in order … after the
    // user checks in we say 'on our way to …' and the second waypoint"): every
    // stop the trip has, numbered, with the one the walker is standing at in
    // front and the rest locked behind it — the card's own rule, read off the
    // same progress engine.
    if (elStops) {
      var stops = Array.isArray(model.stops) ? model.stops : [];
      setHidden(elStops, !stops.length);
      if (stops.length) {
        var sHtml = '';
        for (var sI = 0; sI < stops.length; sI++) {
          var st = stops[sI];
          var isCur = st.state === 'current';
          var isDone = st.state === 'done';
          var stateTxt = isDone
            ? '\u2713 ' + t('widget.tripRoute.checkedIn', 'Checked in')
            : (isCur
              ? (model.hasFix ? t('widget.tripRoute.headingTo', 'Heading to') : t('widget.tripRoute.here', 'You are here'))
              : '');
          // The CURRENT row is the card: where you are heading, how far, when
          // you get there, and the one action that advances the walk.
          var metaBits = [];
          if (stateTxt) metaBits.push(stateTxt);
          if (isCur && model.toNextM != null) metaBits.push(routeLiveDistanceLabel(model.toNextM));
          if (isCur && model.remainingMin != null) {
            metaBits.push(_fmt(t, 'at.routeLive.etaIn', 'arrival in {d}',
              { d: routeLiveDurationLabel(model.remainingMin * 60000) }));
          }
          if (isCur && model.next && model.next.role === 'return') {
            metaBits.push(t('at.routeLive.backToStart', 'back to the start'));
          }
          var rowMeta = metaBits.join(' \u00b7 ');
          sHtml += '<div class="rl-stop' + (isDone ? ' rl-stop--done' : (isCur ? ' rl-stop--current' : ' rl-stop--ahead'))
            + '" role="listitem" data-rl-stop="' + sI + '">'
            + (isCur
              ? '<span class="rl-stop-idx rl-stop-idx--arrow" aria-hidden="true">' + _esc(model.arrow || '\u2191') + '</span>'
              : '<span class="rl-stop-idx" aria-hidden="true">' + (sI + 1) + '</span>')
            + '<span class="rl-stop-name">' + _esc(st.name || t('widget.tripRoute.stop', 'Stop')) + '</span>'
            + (rowMeta
              ? '<span class="rl-stop-meta"><span class="rl-stop-state">' + _esc(rowMeta) + '</span></span>'
              : '')
            + (isCur
              ? '<button type="button" class="rl-stop-btn" data-rl-stop-checkin="' + sI + '"'
                + ' aria-label="' + _esc(_fmt(t, 'at.routeLive.checkInPlace', 'Check in at {name}', { name: st.name || '' })) + '">'
                + _esc(t('widget.tripRoute.checkIn', 'Check in')) + '</button>'
              : '')
            + '</div>';
        }
        try { elStops.innerHTML = sHtml; } catch (_) {}
      }
    }

    var pois = Array.isArray(state.pois) ? state.pois : [];
    if (elPois) {
      // A ROUTE STOP IS NOT A CHIP. It already owns a numbered row in the
      // ordered list, carrying its own state and lock, so listing it here too
      // put "Miguelturra · 2,9 km — check in" beside a row that said that stop
      // was still two away (screenshot). Only places BESIDE the route stay
      // chips: a spring, a shop, a shelter — things the walk does not stop at
      // by order.
      var stopNames = {};
      for (var sN = 0; sN < ((Array.isArray(stops) ? stops : []).length); sN++) {
        if (stops[sN] && stops[sN].name) stopNames[String(stops[sN].name).trim().toLowerCase()] = true;
      }
      var chips = [];
      for (var cI = 0; cI < pois.length; cI++) {
        var c0 = pois[cI] || {};
        if (!c0.name) continue;
        if (c0.stopIndex != null) continue;
        if (stopNames[String(c0.name).trim().toLowerCase()]) continue;
        chips.push({ p: c0, i: cI });
      }
      setHidden(elPois, !chips.length);
      if (chips.length) {
        var userPos = input.userPos;
        // ONE LINE, ALWAYS (user request: "try to fix them all in 1 line if it's
        // possible, if not … show max 2"). The row is painted at three, measured,
        // and repainted at two when three chips plus "See all" cannot share the
        // width — the names truncate inside their chips, they never wrap the row.
        var paintPois = function (maxN) {
        var html = '';
        var maxChips = maxN;
        var shown = Math.min(chips.length, maxChips);
        for (var i = 0; i < shown; i++) {
          var p = chips[i].p;
          var poiIdx = chips[i].i;
          // DISTINCT, CANONICAL, AND MEASURED (user request): each place wears
          // the same stroke glyph and tint its pin wears on the map (the shared
          // `RouteUiHelpers` catalog, resolved by the caller), says how far away
          // it is from the walker RIGHT NOW, and states whether pressing it logs
          // a stop of the route or a place beside it.
          var typeKey = p.pointType || (p.kind === 'resupply' ? 'resupply' : (p.kind === 'camp' ? 'camp' : 'location'));
          var icon = '';
          try { icon = typeof o.placeIcon === 'function' ? (o.placeIcon(typeKey, 15) || '') : ''; } catch (_) { icon = ''; }
          var tint = '';
          try { tint = typeof o.placeTint === 'function' ? (o.placeTint(typeKey) || '') : ''; } catch (_) { tint = ''; }
          if (!icon) icon = '<span aria-hidden="true">\u00b7</span>';
          var awayM = null;
          if (userPos && isFinite(Number(p.lat)) && isFinite(Number(p.lon))) {
            awayM = routeLiveDistanceM(userPos, { lat: Number(p.lat), lon: Number(p.lon) });
          }
          html += '<button type="button" class="rl-poi rl-poi--place"'
            + ' data-rl-poi="' + poiIdx + '"'
            + (tint ? ' style="--rl-tint:' + _esc(tint) + '"' : '')
            + ' aria-label="' + _esc(_fmt(t, 'at.routeLive.centerOnPlace', 'Centre on {name}', { name: p.name }))
            + (awayM != null ? _esc(' · ' + routeLiveDistanceLabel(awayM)) : '') + '">'
            + '<span class="rl-poi-ico" aria-hidden="true">' + icon + '</span>'
            + '<span class="rl-poi-name">' + _esc(p.name) + '</span>'
            + (awayM != null ? '<span class="rl-poi-dist">' + _esc(routeLiveDistanceLabel(awayM)) + '</span>' : '')
            + '</button>';
        }
        if (chips.length > maxChips) {
          var moreLbl = _fmt(t, 'at.routeLive.showAllPois', 'See all {n} places', { n: chips.length });
          html += '<button type="button" class="rl-poi rl-poi--more" data-rl-pois-all="1"'
            + ' aria-label="' + _esc(moreLbl) + '">'
            + _esc(moreLbl) + '</button>';
        }
        return html;
        };
        var tight = false;
        try { elPois.innerHTML = paintPois(3); } catch (_) {}
        // Measured after paint. A hidden or detached HUD reports 0 width — there
        // three is as good a reading as two, so the row keeps what it had.
        var rowW = Number(elPois.clientWidth) || 0;
        if (rowW > 0 && chips.length > 2 && Number(elPois.scrollWidth) > rowW + 1) {
          tight = true;
          try { elPois.innerHTML = paintPois(2); } catch (_) {}
        }
        setAttr(elPois, 'data-rl-pois-tight', tight ? '1' : '0');
      }
    }
    if (elUndo) {
      // A POI press is a record too, and it is not counted by the route's own
      // check-in count — so the caller's "is there anything to take back" wins
      // when it states one.
      var canUndo = (state.canUndo === true) || model.checked > 0;
      setHidden(elUndo, !canUndo);
      setDisabled(elUndo, !canUndo);
    }
    if (follow && model.hasFix && typeof o.onCenter === 'function') {
      try { o.onCenter({ lat: Number(input.userPos.lat), lon: Number(input.userPos.lon) }); } catch (_) {}
    }
    // Re-state the saved position: at mount the map may not have a width yet, so
    // the fraction had nowhere to land. A render after that puts it back.
    _applyLayout();
    return model;
  }

  function _setFollow(on) {
    follow = !!on;
    if (elFollow) setAttr(elFollow, 'aria-pressed', follow ? 'true' : 'false');
    setText(elFollowLbl, follow ? t('at.routeLive.following', 'Following') : t('at.routeLive.follow', 'Follow'));
    if (follow) {
      // The screen stays awake while following: a phone that sleeps mid-walk is
      // the one failure a "follow me" mode must not have (user request: both the
      // follow view and the screen wake, no turn prompts).
      _requestWake();
      render();   // render() centres on the fix when `follow` is on
    } else {
      _releaseWake();
    }
  }

  function _checkIn(target) {
    if (typeof o.onCheckIn !== 'function') return false;
    var res = null;
    try { res = o.onCheckIn(target); } catch (_) { res = null; }
    var ok = !!(res && res.ok !== false && res.skipped !== true);
    setText(elStatus, ok
      ? t('at.routeLive.checkedIn', '✓ Checked in')
      : t('at.routeLive.checkInFailed', 'Could not check in'));
    statusAt = now();
    render();
    return ok;
  }

  // A host whose map is a non-interactive thumbnail (the Active Trip's canvas
  // card) has nothing to centre, so it hides the toggle instead of offering a
  // press that would do nothing. The ⛶ on that card opens the map that follows.
  if (o.allowFollow === false && elFollow) {
    setHidden(elFollow, true);
    if ('disabled' in elFollow) elFollow.disabled = true;
  } else if (elFollow && typeof elFollow.addEventListener === 'function') {
    elFollow.addEventListener('click', function () { _setFollow(!follow); });
  }
  // ── move / fold the card ────────────────────────────────────────────
  if (elCollapse && typeof elCollapse.addEventListener === 'function') {
    elCollapse.addEventListener('click', function () {
      layout.collapsed = !layout.collapsed;
      _applyLayout();
      _saveLayout();
    });
  }
  var _onResize = function () { _applyLayout(); };
  try { if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', _onResize); } catch (_) {}
  function _onCheckin() { try { render(); } catch (_) {} }
  try { if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('td:waypoint-checkin', _onCheckin); } catch (_) {}

  if (elUndo && typeof elUndo.addEventListener === 'function') {
    // The map is where a mis-tap happens, so the map is where it is undone —
    // through the caller's seam, which removes the LAST record and saves it
    // through the store that announces the write.
    elUndo.addEventListener('click', function () {
      var done = false;
      try { done = !!(typeof o.onUndo === 'function' && o.onUndo()); } catch (_) { done = false; }
      setText(elStatus, done
        ? t('at.routeLive.undone', '↶ Check-in taken back')
        : t('at.routeLive.undoFailed', 'Could not take the check-in back'));
      statusAt = now();
      render();
    });
  }
  // ── the HUD's "See all {n} places" ────────────────────────────────────
  //
  // It used to call `globalShowPanel('map')` and then hope `#mp-tab-pois`
  // existed 120 ms later. Both halves were wrong: for the Map panel that entry
  // point does not mount the panel at all (a non-bridge panel falls through to
  // the shared-modal `getContent()` path), and the timer is a race, so on the
  // Active Trip's canvas — whose map is a preview with no sidebar — the press
  // opened nothing and selected nothing (user report 2026-12-11: "fix see all").
  //
  // Three seams, strongest first, and each one is an owner's own contract:
  //   1. a map already on screen: press ITS tab, so the panel's own switch runs
  //      (aria state, remembered choice and the place count all follow);
  //   2. the rail's `mountPanel` with the panel's `openTab` prop — the same
  //      destination Saved Routes uses for "New place";
  //   3. `globalShowPanel`, for a host that owns its own map routing.
  function _openPlacesPanel() {
    try {
      var tab = (doc && typeof doc.getElementById === 'function') ? doc.getElementById('mp-tab-pois') : null;
      if (tab && typeof tab.click === 'function') { tab.click(); return true; }
    } catch (_) { /* no document seam */ }
    try {
      var inRoot = (root && typeof root.querySelector === 'function') ? root.querySelector('#mp-tab-pois') : null;
      if (inRoot && typeof inRoot.click === 'function') { inRoot.click(); return true; }
    } catch (_) { /* the HUD is not inside the panel body */ }
    try {
      var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      if (insp && typeof insp.mountPanel === 'function') {
        try {
          insp.mountPanel('map', { openTab: 'pois' }, { push: true, fullscreen: true });
          return true;
        } catch (_) { /* fall through to the shell entry point */ }
      }
    } catch (_) { /* no rail */ }
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('map', { openTab: 'pois' });
        return true;
      }
    } catch (_) { /* nothing left to open it with */ }
    return false;
  }

  if (root && typeof root.addEventListener === 'function') {
    // ONE delegated listener: the places list is re-painted on every render, so a
    // per-button binding would be dropped with the node it was bound to.
    root.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      // One delegated listener for the ORDERED rows too: a re-render replaces
      // every row, so per-row bindings would be dropped with their nodes.
      var rowBtn = target.closest('[data-rl-stop-checkin]');
      if (rowBtn && typeof rowBtn.getAttribute === 'function') {
        var rowIdx = parseInt(rowBtn.getAttribute('data-rl-stop-checkin'), 10);
        var rowStop = (model && Array.isArray(model.stops)) ? model.stops[isNaN(rowIdx) ? -1 : rowIdx] : null;
        if (rowStop && !rowStop.locked) _checkIn({ kind: 'stop', index: rowStop.index, name: rowStop.name });
        return;
      }
      var seeAllBtn = target.closest('[data-rl-pois-all]');
      if (seeAllBtn) {
        _openPlacesPanel();
        return;
      }
      var btn = target.closest('[data-rl-poi]');
      if (!btn || typeof btn.getAttribute !== 'function') return;
      // A PLACE CHIP NAVIGATES, IT DOES NOT LOG (user request 2026-11-28).
      // Pressing "Punto de interés 2 · 658 m" used to check it in, which wrote a
      // stop the walker never reached; the chip is a map control — it centres
      // the map on that pin so the walker can look at it. Logging a place stays
      // where it belongs: the place's own details.
      var state = getState() || {};
      var idx = parseInt(btn.getAttribute('data-rl-poi'), 10);
      var place = (Array.isArray(state.pois) ? state.pois : [])[isNaN(idx) ? -1 : idx];
      if (!place) return;
      if (place.stopIndex != null) {
        // A route stop only reaches here from a stale chip; its row owns it.
        _checkIn({ kind: 'stop', index: Number(place.stopIndex), name: place.name });
        return;
      }
      if (typeof o.onCenter === 'function' && isFinite(Number(place.lat)) && isFinite(Number(place.lon))) {
        try { o.onCenter({ lat: Number(place.lat), lon: Number(place.lon) }); } catch (_) {}
      }
    });
  }

  var gps = o.gps || null;
  if (gps && typeof gps.subscribe === 'function') {
    try {
      unsub = gps.subscribe(function (snap) {
        if (!snap) return;
        if (snap.status === 'connected' && typeof snap.lat === 'number' && typeof snap.lon === 'number') {
          var tNow = now();
          var step = lastFix
            ? routeLiveDistanceM(lastFix, { lat: snap.lat, lon: snap.lon }) : null;
          // A phone standing still reports ±5–15 m of noise, which would invent
          // a walking pace out of nothing; a 500 m jump between two fixes is a
          // relock, not a stride. Both are dropped.
          if (step != null && step >= 8 && step <= 500) {
            if (trackStartMs == null) trackStartMs = lastFix.t;
            trackM += step;
          }
          lastFix = { lat: snap.lat, lon: snap.lon, t: tNow };
          pos = { lat: snap.lat, lon: snap.lon, accuracyM: snap.accuracyM };
          if (typeof snap.heading === 'number' && isFinite(snap.heading)) heading = snap.heading;
          render();
        }
      });
      if (typeof gps.start === 'function') { try { gps.start(); } catch (_) {} }
    } catch (_) { unsub = null; }
  }

  function _onVisibility() {
    try {
      if (doc && doc.visibilityState === 'visible' && follow && !wakeSentinel) _requestWake();
    } catch (_) {}
  }
  try { if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', _onVisibility); } catch (_) {}

  _loadLayout();
  render();
  _applyLayout();
  var tickMs = _num(o.tickMs);
  if (tickMs !== 0) {
    timer = setInterval(function () {
      try { if (root && root.isConnected === false) { destroy(); return; } } catch (_) {}
      render();
    }, tickMs && tickMs > 0 ? tickMs : 30000);
  }

  function destroy() {
    if (timer) { try { clearInterval(timer); } catch (_) {} timer = null; }
    if (unsub) { try { unsub(); } catch (_) {} unsub = null; }
    try { if (doc && typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', _onVisibility); } catch (_) {}
    try { if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', _onResize); } catch (_) {}
    try { if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('td:waypoint-checkin', _onCheckin); } catch (_) {}
    _releaseWake();
  }

  return {
    // The node the HUD lives in. A host that re-renders its own markup can use
    // it to tell a LIVE HUD from one whose card was replaced underneath it.
    root: root,
    render: render,
    destroy: destroy,
    model: function () { return model; },
    isFollowing: function () { return follow; },
    setFollow: _setFollow,
    setPosition: function (p) { pos = p || null; if (pos) render(); }
  };
}
