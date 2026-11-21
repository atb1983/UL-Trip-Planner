/**
 * js/waypoint-checkins.mjs — per-waypoint user state: check-ins + resupply stops
 * =============================================================================
 * ONE owner for the state a ROUTE keeps per WAYPOINT:
 *
 *   1. Check-in records (`td_wp_checkins`, PR-TF.9) + a thin bridge to
 *      PaceEngine.checkInPace, so the readers that show pace (the Trip Route
 *      card's current-waypoint row — the one check-in surface since the
 *      Waypoint Check-In widget was merged into it) report the REAL on-trail
 *      pace instead of the old hardcoded demo "12 Min Ahead".
 *   2. Resupply stops (`td_resupply_stops`): which waypoints the user has
 *      TAGGED as places they can restock water/food. The resupply PLAN used to
 *      be app-guessed — HydrationScenario split the trip into fixed legs and
 *      told the user a leg needed resupply — and the surfaces that showed it
 *      said so in their own copy ("Add resupply waypoints in the trip
 *      dialer"). This is that seam: the user's tags are the plan's input, and
 *      every surface (Trip Dialer, Trip Route card, hydration planner, Gear
 *      Pack rows) reads the same answer.
 *
 * BOTH stores are route-scoped (routeKey) so one trip never pollutes another,
 * and both are keyed by the SAME canonical waypoint id (`waypointId`) — a
 * tagged stop and a check-in are the same waypoint by the same rule.
 *
 * Resupply-stop shape (one flat list, exactly like check-ins):
 *   td_resupply_stops = [ { routeKey: 'default', wpId: 'wp-2' }, ... ]
 * The key is registered as USER-OWNED in js/trip-dialed-storage.mjs (and its
 * Login.html mirror) so a sign-out on a shared browser does not hand the next
 * account the last user's plan.
 *
 * GAS include-pipeline safe (no ESM statements): attaches `window.WaypointCheckins`
 * and mirrors the public API for Node tests via the `module.exports` guard.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'td_wp_checkins';
  var MAX = 50;
  // Announced on every write so reader surfaces (the Trip Route widget's
  // "you are here" marks, the AT hero band) can re-read the store instead of
  // waiting for a remount.
  var EVENT = 'td:waypoint-checkin';

  function _valid(e) {
    return !!e && typeof e === 'object'
      && typeof e.timestamp === 'number' && isFinite(e.timestamp)
      && typeof e.wpId === 'string' && e.wpId.length > 0;
  }

  /** Read + validate stored check-ins (malformed/missing → []). */
  function loadCheckins(store, routeKey) {
    var raw = null;
    try { raw = store ? store.getItem(STORAGE_KEY) : null; } catch (_) { raw = null; }
    var arr = [];
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) arr = parsed;
      } catch (_) { arr = []; }
    }
    arr = arr.filter(_valid);
    if (routeKey != null) {
      arr = arr.filter(function (e) { return e.routeKey === routeKey; });
    }
    arr.sort(function (a, b) { return a.timestamp - b.timestamp; });
    return arr;
  }

  /**
   * Announce a write so every reader surface can re-read the store. Called
   * from saveCheckins — the ONE seam every writer already goes through — so
   * no writer can forget it. Carries NO detail on purpose: readers re-read
   * the store, so a partial or mis-derived payload can never mislead them.
   */
  function announce() {
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
          && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent(EVENT));
      }
    } catch (_) { /* no window events (Node tests) — non-fatal */ }
  }

  /** Persist a list (capped, malformed-safe) and announce the write. */
  function saveCheckins(list, store) {
    if (!store) return;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX)));
    } catch (_) { /* storage full/blocked — non-fatal */ }
    announce();
  }

  /**
   * Append a check-in to the list (returns a NEW array). Entry shape:
   * { wpId, routeKey, timestamp, lat?, lon? }. Non-numeric lat/lon are
   * dropped (pace needs real coordinates); timestamp normalized.
   */
  function recordCheckin(list, entry) {
    if (!Array.isArray(list)) list = [];
    if (!entry || typeof entry !== 'object') return list;
    var t = Number(entry.timestamp);
    if (!isFinite(t) || t <= 0) return list;
    var rec = {
      wpId: String(entry.wpId == null ? '' : entry.wpId),
      routeKey: String(entry.routeKey == null ? 'default' : entry.routeKey),
      timestamp: t,
    };
    if (typeof entry.lat === 'number' && isFinite(entry.lat)
        && typeof entry.lon === 'number' && isFinite(entry.lon)) {
      rec.lat = entry.lat;
      rec.lon = entry.lon;
    }
    if (!rec.wpId) return list;
    return list.concat([rec]).slice(-MAX);
  }

  // ── Corrections (audit 2026-11 §3.13) ─────────────────────────────────
  //
  // A record was append-only: a tap on the wrong stop moved the pointer, the
  // percentage, the pace sample and the ETA everywhere, with no way back. These
  // three operations are the store's own answer; callers save the new list
  // through saveCheckins/saveBreaks, which announces the write so every reader
  // re-reads instead of keeping a stale number.
  //
  // A selector with no fields matches NOTHING on purpose — "remove every
  // check-in" is a nuclear action, not an edit.
  function _matchesRecord(rec, sel) {
    if (!rec || typeof rec !== 'object' || !sel || typeof sel !== 'object') return false;
    var any = false;
    if (sel.wpId != null) { any = true; if (String(rec.wpId) !== String(sel.wpId)) return false; }
    if (sel.routeKey != null) { any = true; if (String(rec.routeKey) !== String(sel.routeKey)) return false; }
    if (sel.timestamp != null) { any = true; if (Number(rec.timestamp) !== Number(sel.timestamp)) return false; }
    return any;
  }

  /** Remove matching check-ins; returns a NEW array (idempotent). */
  function removeCheckin(list, sel) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (rec) { return !_matchesRecord(rec, sel); });
  }

  /**
   * Correct a record's timestamp (and coordinates when both are valid). The
   * record keeps its identity, so the chronology shows a corrected arrival
   * rather than a gap. Invalid patches are refused, never half-applied.
   */
  function updateCheckin(list, sel, patch) {
    if (!Array.isArray(list)) return [];
    if (!patch || typeof patch !== 'object') return list;
    var clean = {};
    if (patch.timestamp != null) {
      var t = Number(patch.timestamp);
      if (!isFinite(t) || t <= 0) return list;
      clean.timestamp = t;
    }
    var hasLat = typeof patch.lat === 'number' && isFinite(patch.lat);
    var hasLon = typeof patch.lon === 'number' && isFinite(patch.lon);
    if (hasLat && hasLon) { clean.lat = patch.lat; clean.lon = patch.lon; }
    if (!Object.keys(clean).length) return list;
    return list.map(function (rec) {
      return _matchesRecord(rec, sel) ? Object.assign({}, rec, clean) : rec;
    });
  }

  /** Remove matching breaks; an open break is matched by its startedAt. */
  function removeBreak(list, sel) {
    if (!Array.isArray(list)) return [];
    if (!sel || typeof sel !== 'object') return list;
    var any = false;
    if (sel.startedAt != null) any = true;
    if (sel.routeKey != null) any = true;
    if (!any) return list;
    return list.filter(function (rec) {
      if (!rec || typeof rec !== 'object') return true;
      if (sel.startedAt != null && Number(rec.startedAt) !== Number(sel.startedAt)) return true;
      if (sel.routeKey != null && String(rec.routeKey) !== String(sel.routeKey)) return true;
      return false;
    });
  }

  // ── Resupply stops ────────────────────────────────────────────────────
  //
  // The user's own resupply plan: which waypoints they can restock at. One
  // route-scoped list, keyed by the canonical waypoint id, mirroring the
  // check-in store above (same shape, same store seam, same announcing rule so
  // every reader re-reads instead of waiting for a remount).
  //
  // A stop is only USED as a leg boundary when it sits BETWEEN the trip's
  // first and last waypoint: tagging the trailhead or the destination is not a
  // restock point on the way, and `resupplyStopFractions` refuses to invent a
  // zero-length leg from one.

  var RESUPPLY_KEY = 'td_resupply_stops';
  // Per route. A plan with more than this many stops is not a plan — it is a
  // cap so a hand-edited/corrupt store cannot make the plan math iterate
  // without bound.
  var RESUPPLY_MAX = 20;
  // Announced on every write so the Trip Dialer pips, the Trip Route card and
  // the hydration planner re-read the store (same contract as EVENT above).
  var RESUPPLY_EVENT = 'td:resupply-stops';

  /** A stored resupply record is valid when it names a waypoint. */
  function _validStop(rec) {
    return !!rec && typeof rec === 'object'
      && typeof rec.wpId === 'string' && rec.wpId.length > 0;
  }

  /** The route bucket a record belongs to; a missing key is the 'default' bucket. */
  function _stopRouteKey(rec) {
    return String(rec && rec.routeKey != null ? rec.routeKey : 'default');
  }

  /** Read + validate stored resupply stops (malformed/missing → []).
   *  `routeKey` filters to one route's tags (string-compared, so a routeId
   *  persisted as a number still matches the string the readers derive). */
  function loadResupplyStops(store, routeKey) {
    var raw = null;
    try { raw = store ? store.getItem(RESUPPLY_KEY) : null; } catch (_) { raw = null; }
    var arr = [];
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) arr = parsed;
      } catch (_) { arr = []; }
    }
    arr = arr.filter(_validStop);
    if (routeKey != null) {
      var wanted = String(routeKey);
      arr = arr.filter(function (e) { return _stopRouteKey(e) === wanted; });
    }
    return arr;
  }

  /** Announce a resupply-stop write so every reader can re-read the store. */
  function announceResupply() {
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
          && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent(RESUPPLY_EVENT));
      }
    } catch (_) { /* no window events (Node tests) — non-fatal */ }
  }

  /**
   * Persist the whole stop list and announce the write.
   *
   * Deliberately does NOT filter: validation belongs to the READ
   * (`loadResupplyStops`, which drops what it cannot use) and a write that
   * pruned would delete records the reader only hides — which is exactly what
   * `rekeyResupplyStops` must not do, since a migration may only touch
   * `routeKey`. Same contract as `saveCheckins` above.
   */
  function saveResupplyStops(list, store) {
    if (!store) return;
    if (!Array.isArray(list)) list = [];
    try {
      store.setItem(RESUPPLY_KEY, JSON.stringify(list));
    } catch (_) { /* storage full/blocked — non-fatal */ }
    announceResupply();
  }

  /**
   * Tag/untag ONE waypoint as a resupply stop (returns a NEW list).
   * Pure — the caller persists it through saveResupplyStops. A new tag is
   * refused once that route already holds RESUPPLY_MAX stops (the cap is per
   * route, not global: the store is shared by every trip on the browser).
   */
  function toggleResupplyStop(list, routeKey, wpId) {
    if (!Array.isArray(list)) list = [];
    var key = String(routeKey == null ? 'default' : routeKey);
    var id = String(wpId == null ? '' : wpId);
    if (!id) return list;
    var next = [];
    var found = false;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!_validStop(e)) continue;
      if (_stopRouteKey(e) === key && e.wpId === id) { found = true; continue; }
      next.push(e);
    }
    if (found) return next;
    var onRoute = 0;
    for (var j = 0; j < next.length; j++) {
      if (_stopRouteKey(next[j]) === key) onRoute++;
    }
    if (onRoute >= RESUPPLY_MAX) return list;
    return next.concat([{ routeKey: key, wpId: id }]);
  }

  /** Is this waypoint (on this route) tagged as a resupply stop? */
  function isResupplyStop(list, routeKey, wpId) {
    if (!Array.isArray(list)) return false;
    var key = String(routeKey == null ? 'default' : routeKey);
    var id = String(wpId == null ? '' : wpId);
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (_validStop(e) && _stopRouteKey(e) === key && e.wpId === id) return true;
    }
    return false;
  }

  /** The tagged waypoint ids for one route (strings; [] when none). */
  function resupplyStopIds(store, routeKey) {
    var list = loadResupplyStops(store);
    var key = String(routeKey == null ? 'default' : routeKey);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (_stopRouteKey(list[i]) === key) out.push(list[i].wpId);
    }
    return out;
  }

  // ── Camp stops: the user's own sleep plan ───────────────────────────
  // Which waypoints the user plans to sleep at. Its OWN store (not a flag on
  // the resupply records): "I sleep here" and "I restock here" are different
  // statements and a trip can make one without the other. Same shape
  // (`{ routeKey, wpId }`), same seam, same cap, same announcing rule as the
  // resupply list above, and the SAME canonical waypoint id, because both
  // describe the same waypoints.
  var CAMP_KEY = 'td_camp_stops';
  var CAMP_MAX = 20;
  var CAMP_EVENT = 'td:camp-stops';

  /** Read + validate the stored camp marks (malformed/missing → []). */
  function loadCampStops(store, routeKey) {
    var raw = null;
    try { raw = store ? store.getItem(CAMP_KEY) : null; } catch (_) { raw = null; }
    var arr = [];
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) arr = parsed;
      } catch (_) { arr = []; }
    }
    arr = arr.filter(_validStop);
    if (routeKey != null) {
      var wanted = String(routeKey);
      arr = arr.filter(function (e) { return _stopRouteKey(e) === wanted; });
    }
    return arr;
  }

  /** Announce a camp-mark write so every reader can re-read the store. */
  function announceCamp() {
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
          && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent(CAMP_EVENT));
      }
    } catch (_) { /* no window events (Node tests) — non-fatal */ }
  }

  /** Persist the whole camp list and announce the write (same contract as
   *  `saveResupplyStops`: validation belongs to the READ, so a write never
   *  prunes a record the reader only hides). */
  function saveCampStops(list, store) {
    if (!store) return;
    if (!Array.isArray(list)) list = [];
    try {
      store.setItem(CAMP_KEY, JSON.stringify(list));
    } catch (_) { /* storage full/blocked — non-fatal */ }
    announceCamp();
  }

  /** Tag/untag ONE waypoint as a camp (returns a NEW list). Pure — the caller
   *  persists it through saveCampStops; capped per route like resupply. */
  function toggleCampStop(list, routeKey, wpId) {
    if (!Array.isArray(list)) list = [];
    var key = String(routeKey == null ? 'default' : routeKey);
    var id = String(wpId == null ? '' : wpId);
    if (!id) return list;
    var next = [];
    var found = false;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!_validStop(e)) continue;
      if (_stopRouteKey(e) === key && e.wpId === id) { found = true; continue; }
      next.push(e);
    }
    if (found) return next;
    var onRoute = 0;
    for (var j = 0; j < next.length; j++) {
      if (_stopRouteKey(next[j]) === key) onRoute++;
    }
    if (onRoute >= CAMP_MAX) return list;
    return next.concat([{ routeKey: key, wpId: id }]);
  }

  /** Is this waypoint (on this route) marked as a camp? */
  function isCampStop(list, routeKey, wpId) {
    if (!Array.isArray(list)) return false;
    var key = String(routeKey == null ? 'default' : routeKey);
    var id = String(wpId == null ? '' : wpId);
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (_validStop(e) && _stopRouteKey(e) === key && e.wpId === id) return true;
    }
    return false;
  }

  /** The camp-marked waypoint ids for one route (strings; [] when none). */
  function campStopIds(store, routeKey) {
    var list = loadCampStops(store);
    var key = String(routeKey == null ? 'default' : routeKey);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (_stopRouteKey(list[i]) === key) out.push(list[i].wpId);
    }
    return out;
  }

  /** The camp half of `rekeyResupplyStops`: marks ride the route key with the
   *  trip's other route-scoped records, or they read as never made. */
  function rekeyCampStops(fromKey, toKey, store) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st || fromKey == null || toKey == null) return 0;
    if (String(fromKey) === String(toKey)) return 0;
    var arr = null;
    try {
      var raw = st.getItem(CAMP_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(parsed)) return 0;
      arr = parsed;
    } catch (_) { return 0; }
    var moved = 0;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i];
      if (e && typeof e === 'object' && String(e.routeKey) === String(fromKey)) {
        e.routeKey = String(toKey);
        moved++;
      }
    }
    if (!moved) return 0;
    saveCampStops(arr, st);
    return moved;
  }

  /**
   * Map a route's tagged stops onto LEG BOUNDARIES for the resupply plan.
   *
   * Returns `[{ index, wpId, fraction, label }]` sorted ascending by `fraction`,
   * where `fraction` is the share of the ROUTE the stop sits at (0..1) and
   * `label` is the waypoint's own name — the hydration surfaces say WHERE to
   * restock (user request), and a fraction cannot name a place.
   *
   * Fractions come from the route's OWN cumulative distance when the stats
   * carry per-waypoint legs (`RouteUiHelpers.computeRouteStats(...).legs`) — a
   * stop two thirds of the way along a 30 km route is fraction 0.67, not
   * 2/3-of-the-waypoint-count — and fall back to an even split by waypoint
   * index when the route has no measurable legs (a name-only manual chain has
   * no distances to weight by, and an empty answer would silently drop the
   * user's plan).
   *
   * Only INTERIOR waypoints qualify: a tag on the first or last point is not a
   * restock in the middle of the walk, and admitting one would create a
   * zero-length leg (a "leg" the user cannot carry anything for).
   */
  /**
   * A waypoint's display name. Same fallback `currentWaypoint` uses, so a stop
   * is never named one way by the route surfaces and another way by the plan.
   */
  function _waypointLabel(wp, index) {
    return (wp && wp.name != null && String(wp.name)) ? String(wp.name) : 'Waypoint ' + (index + 1);
  }

  function resupplyStopFractions(waypoints, stopIds, stats) {
    var wps = Array.isArray(waypoints) ? waypoints : [];
    var n = wps.length;
    if (n < 3 || !Array.isArray(stopIds) || !stopIds.length) return [];
    var want = {};
    for (var s = 0; s < stopIds.length; s++) want[String(stopIds[s])] = true;
    var legs = (stats && Array.isArray(stats.legs)) ? stats.legs : null;
    var totalKm = (legs && legs.length >= n && typeof legs[n - 1] === 'number' && legs[n - 1] > 0)
      ? legs[n - 1] : null;
    var out = [];
    for (var i = 1; i < n - 1; i++) {
      var id = waypointId(wps[i], i);
      if (!want[id]) continue;
      var fraction = totalKm
        ? (typeof legs[i] === 'number' ? legs[i] / totalKm : null)
        : i / (n - 1);
      if (fraction == null || !isFinite(fraction) || fraction <= 0 || fraction >= 1) continue;
      out.push({
        index: i,
        wpId: id,
        fraction: Math.round(fraction * 1000) / 1000,
        label: _waypointLabel(wps[i], i)
      });
    }
    out.sort(function (a, b) { return a.fraction - b.fraction; });
    return out.slice(0, RESUPPLY_MAX);
  }

  /**
   * The whole resupply plan input for one trip draft, resolved through the
   * SHARED route bridge so the dialer, the route card and the planner cannot
   * describe different routes:
   *
   *   { routeKey, ids, waypoints, stops: [{ index, wpId, fraction, label }] }
   *
   * `stops` is exactly what HydrationScenario.calculateScenario consumes as
   * `resupplyStops`. Callers that only need to render tags use `ids`.
   * `store` is injectable for tests; it defaults to localStorage.
   */
  function resupplyPlanFor(draft, store) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    var RH = (typeof window !== 'undefined' && window.RouteUiHelpers) ? window.RouteUiHelpers : null;
    var route = null;
    var waypoints = [];
    try {
      if (RH && typeof RH.resolveActiveRoute === 'function') route = RH.resolveActiveRoute(draft);
    } catch (_) { route = null; }
    if (route && Array.isArray(route.waypoints)) waypoints = route.waypoints;
    else {
      try {
        if (RH && typeof RH.readActiveRouteWaypoints === 'function') {
          waypoints = RH.readActiveRouteWaypoints(draft) || [];
        }
      } catch (_) { waypoints = []; }
    }
    var routeKey = 'default';
    try {
      if (RH && typeof RH.activeRouteKey === 'function') routeKey = RH.activeRouteKey(draft);
      else if (draft && draft.routeId) routeKey = String(draft.routeId);
    } catch (_) { routeKey = 'default'; }
    var stats = null;
    try {
      if (RH && typeof RH.computeRouteStats === 'function') {
        stats = RH.computeRouteStats(route || { waypoints: waypoints });
      }
    } catch (_) { stats = null; }
    var ids = resupplyStopIds(st, routeKey);
    return {
      routeKey: routeKey,
      ids: ids,
      waypoints: waypoints,
      stops: resupplyStopFractions(waypoints, ids, stats)
    };
  }

  /**
   * Move every tagged resupply stop from ONE route bucket to another (returns
   * how many moved) — the resupply half of `rekeyCheckins`, and needed for the
   * same case: a trip whose route association is dropped by the residue
   * reconcile reads a different `routeKey` afterwards, so tags left in the old
   * bucket would be invisible (still on the device) and the user's plan would
   * read as gone.
   *
   * Rewrites from the RAW stored array (not through loadResupplyStops, which
   * filters) so a record this API would reject survives the migration — only
   * `routeKey` is touched.
   *
   * @param {string} fromKey the bucket being vacated
   * @param {string} toKey the bucket the trip reads now
   * @param {Storage} [store] storage override (tests); defaults to localStorage
   * @returns {number} how many records moved (0 = nothing written)
   */
  function rekeyResupplyStops(fromKey, toKey, store) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st || fromKey == null || toKey == null) return 0;
    if (String(fromKey) === String(toKey)) return 0;
    var arr = null;
    try {
      var raw = st.getItem(RESUPPLY_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(parsed)) return 0;
      arr = parsed;
    } catch (_) { return 0; }
    var moved = 0;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i];
      if (e && typeof e === 'object' && String(e.routeKey) === String(fromKey)) {
        e.routeKey = String(toKey);
        moved++;
      }
    }
    if (!moved) return 0;
    saveResupplyStops(arr, st);
    return moved;
  }

  /**
   * Canonical waypoint id. Route points carry an explicit `id`; fall back to
   * `wp-<index>` — the SAME derivation the check-in widget uses, so a route
   * read here and there can never disagree about which record belongs where.
   */
  function waypointId(wp, index) {
    if (wp && wp.id != null && String(wp.id)) return String(wp.id);
    return 'wp-' + index;
  }

  // The RETURN stop's canonical id (user request 2026-11: "if the trip doesn't
  // have a destination the last check-in should be 'return'"). A loop trip
  // ends back at the trailhead, and that stop is not a route waypoint — it is
  // derived from the trip shape. It still needs an ID the check-in store can
  // key on, and it must be the SAME id on every surface, so it lives here
  // beside `waypointId` (the other id rule) rather than being spelled at each
  // call site. `wp-`-prefixed so it can never collide with an index-derived id.
  var RETURN_WP_ID = 'wp-return';

  /**
   * When the trip in `draft` started, in ms, or null when nothing states it.
   *
   * Check-in records are route-scoped, and an origin-only round trip's bucket is
   * literally 'default' with the stable ids 'wp-0' / 'wp-return'. A new trip at
   * the same trailhead therefore reads the PREVIOUS trip's records as its own and
   * reports a complete loop before the walker has checked in. Readers use this
   * as a lower bound so a finished trip's records cannot tick a fresh one.
   * Null keeps the readers' old behaviour instead of guessing.
   */
  /**
   * The stamp the trip went LIVE (`mission_deployed_at`, epoch ms; legacy
   * locale strings still parse). Null when nothing was deployed — a planned
   * trip is not a running one.
   */
  function deployedMs(store) {
    try {
      var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
      if (!st) return null;
      var raw = st.getItem('mission_deployed_at');
      if (raw == null || raw === '') return null;
      var s = String(raw).trim();
      var n = /^\d+$/.test(s) ? Number(s) : Date.parse(s);
      return (isFinite(n) && n > 0) ? n : null;
    } catch (_) { return null; }
  }

  function tripStartMs(draft, store) {
    draft = draft || {};
    var start = null;
    var cands = [draft.startedAt, draft.tripStartedAt, draft.startTimestamp, draft.startAt];
    for (var i = 0; i < cands.length && start == null; i++) {
      var v = cands[i];
      var n = (typeof v === 'number') ? v
        : (typeof v === 'string' && v.trim() ? Date.parse(v) : NaN);
      if (isFinite(n) && n > 0) start = n;
    }
    if (start == null && draft.startDate) {
      var stamp = String(draft.startDate) + (draft.startTime ? ' ' + String(draft.startTime) : '');
      var parsed = Date.parse(stamp);
      if (isFinite(parsed) && parsed > 0) start = parsed;
    }
    if (start == null) return null;
    // A trip is LIVE from the moment it was deployed, whatever hour the plan
    // names for departure. A scheduled start still ahead of the clock used to
    // become the lower bound every reader filters with, so a check-in written
    // right now was dropped the instant it was stored (user report 2026-11-21:
    // the press toasted, and the stop stayed "You are here"). The deploy is the
    // trip's real start event, so it wins while it is the earlier of the two.
    var live = deployedMs(store);
    return (live != null && live < start) ? live : start;
  }

  /**
   * Drop records that predate `since` (a previous trip's check-ins). Records
   * with no timestamp are kept — an unknown age is not evidence of staleness.
   */
  function sinceFilter(checkins, since) {
    if (!Array.isArray(checkins)) return [];
    var from = Number(since);
    if (!isFinite(from) || from <= 0) return checkins.slice();
    return checkins.filter(function (rec) {
      var ts = Number(rec && rec.timestamp);
      return !isFinite(ts) || ts >= from;
    });
  }


  /**
   * Canonical "where am I" pointer for a route (docs/weather-providers.md
   * check-in progress pointer): the FIRST waypoint that has no check-in — the
   * one the user is heading to — or null when all of them are checked in.
   * A waypoint counts as passed when a check-in record names it OR it carries
   * an explicit `checkedIn` flag. Shared by the check-in widget, the Active
   * Trip hero and the envelope re-anchor so all three name the same place.
   *
   * Returns { index, id, name, lat, lon, nextIndex, total } or null.
   */
  function currentWaypoint(waypoints, checkins, opts) {
    if (!Array.isArray(waypoints) || !waypoints.length) return null;
    opts = opts || {};
    var passed = {};
    for (var c = 0; c < (checkins || []).length; c++) {
      var rec = checkins[c];
      if (rec && rec.wpId != null && String(rec.wpId)) passed[String(rec.wpId)] = true;
    }
    for (var i = 0; i < waypoints.length; i++) {
      var wp = waypoints[i] || {};
      var id = waypointId(wp, i);
      if (passed[id] || wp.checkedIn === true) continue;
      return {
        index: i,
        id: id,
        name: wp.name ? String(wp.name) : 'Waypoint ' + (i + 1),
        lat: (typeof wp.lat === 'number' && isFinite(wp.lat)) ? wp.lat : null,
        lon: (typeof wp.lon === 'number' && isFinite(wp.lon)) ? wp.lon : null,
        nextIndex: i + 1,
        total: waypoints.length
      };
    }
    // Every waypoint checked in → the trip is complete (no pointer).
    return null;
  }

  /**
   * True when the route has at least one check-in but the pointer ran out —
   * i.e. the user is at/through the last waypoint. Distinguishes "complete"
   * from "not started" (which also yields a null pointer for an empty list).
   */
  function isComplete(waypoints, checkins) {
    if (!Array.isArray(waypoints) || !waypoints.length) return false;
    if (!Array.isArray(checkins) || !checkins.length) return false;
    return currentWaypoint(waypoints, checkins) === null;
  }

  // ── ONE way to CHECK IN ───────────────────────────────────────────────
  //
  // Every surface that offers a check-in (the Active Trip's route tab, the Trip
  // Route panel's rows, the Trip Dialer's Return CTA) used to repeat load →
  // resolve id → record → save with its OWN route-key derivation, id rule and
  // round-trip rule (audit 2026-11-20). Those copies are how one press could
  // move the hero band but not the card, or log a loop's return twice, so the
  // write lives here now: the store owns the canonical id (`waypointId`, and
  // `RETURN_WP_ID` for a loop's return stop), the round-trip rule, the
  // coordinates, the cap and the announcement. Callers RENDER; they never
  // decide what a check-in means.
  //
  //   checkIn(store, draft, { waypoints, index, routeKey, roundTrip, totalWps,
  //                           wpId, lat, lon, nowMs })
  //
  // Returns `{ ok, skipped, returned, wpId, routeKey, checkins }`:
  //   ok:false   → no store / the write was refused; nothing was announced.
  //   skipped    → this stop is already checked in (a double tap, or a Return
  //                already logged). No second record and no announcement,
  //                because the state did not change.
  //   returned   → the press closed a loop trip at RETURN_WP_ID.
  function checkIn(store, draft, opts) {
    opts = opts || {};
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    var none = { ok: false, skipped: false, returned: false, wpId: '', routeKey: 'default', checkins: [] };
    if (!st) return none;
    var routeKey = _routeKeyOf(draft, opts.routeKey);
    var wps = Array.isArray(opts.waypoints) ? opts.waypoints : [];
    var index = (typeof opts.index === 'number' && isFinite(opts.index) && opts.index >= 0)
      ? Math.floor(opts.index) : 0;
    var totalWps = (typeof opts.totalWps === 'number' && isFinite(opts.totalWps))
      ? opts.totalWps : wps.length;
    var wp = wps[index] || null;
    var baseId = '';
    if (opts.wpId != null && String(opts.wpId)) baseId = String(opts.wpId);
    else if (wp) baseId = waypointId(wp, index);
    var existing = [];
    try { existing = loadCheckins(st, routeKey) || []; } catch (_) { existing = []; }
    // "Already checked in" is THIS trip's question. A record from an earlier
    // trip in the same bucket used to make the press a no-op while every
    // reader, which filters by the trip start, showed the stop as undone (user
    // report 2026-11-21: the route card's action "doesn't seem to work"). The
    // list itself is never truncated — the older trip keeps its history — the
    // caller states the same `since` its readers use.
    var seen = {};
    var seenList = existing;
    if (typeof opts.since === 'number' && isFinite(opts.since) && typeof sinceFilter === 'function') {
      try { seenList = sinceFilter(existing, opts.since) || []; } catch (_) { seenList = existing; }
    }
    for (var i = 0; i < seenList.length; i++) {
      if (seenList[i] && seenList[i].wpId != null) seen[String(seenList[i].wpId)] = true;
    }
    // A loop trip has one route waypoint: the first press is the departure at
    // that stop, the second closes the loop at the store's Return id. Both
    // branches are stated here once, so no panel can invent a third rule.
    var wpId = baseId;
    var returned = false;
    if (opts.roundTrip === true && totalWps === 1 && baseId && seen[baseId]) {
      wpId = RETURN_WP_ID;
      returned = !seen[RETURN_WP_ID];
    }
    if (!wpId) return Object.assign({}, none, { routeKey: routeKey, checkins: existing });
    if (seen[wpId]) {
      return { ok: true, skipped: true, returned: false, wpId: wpId, routeKey: routeKey, checkins: existing };
    }
    var at = (typeof opts.nowMs === 'number' && isFinite(opts.nowMs)) ? opts.nowMs : Date.now();
    var rec = { wpId: wpId, routeKey: routeKey, timestamp: at };
    var lat = (wp && typeof wp.lat === 'number' && isFinite(wp.lat)) ? wp.lat
      : ((typeof opts.lat === 'number' && isFinite(opts.lat)) ? opts.lat : null);
    var lon = (wp && typeof wp.lon === 'number' && isFinite(wp.lon)) ? wp.lon
      : ((typeof opts.lon === 'number' && isFinite(opts.lon)) ? opts.lon : null);
    if (lat != null && lon != null) { rec.lat = lat; rec.lon = lon; }
    var next = recordCheckin(existing, rec);
    if (next === existing) return Object.assign({}, none, { routeKey: routeKey, wpId: wpId, checkins: existing });
    try { saveCheckins(next, st); } catch (_) {
      return Object.assign({}, none, { routeKey: routeKey, wpId: wpId, checkins: existing });
    }
    // A check-in means the user is moving again — end any running break for this route.
    try {
      var _brList = loadBreaks(st, routeKey) || [];
      if (activeBreak(_brList, routeKey)) saveBreaks(endBreak(_brList, routeKey, at), st);
    } catch (_) { /* break end is best-effort; check-in already recorded */ }
    return { ok: true, skipped: false, returned: returned, wpId: wpId, routeKey: routeKey, checkins: next };
  }

  /**
   * Real pace from the first/last check-in of a route. Delegates to
   * PaceEngine.checkInPace (injected or read from window). Returns its
   * result or { ok: false } — never fabricates data.
   */
  function paceSummary(list, opts, checkInPaceImpl) {
    var impl = checkInPaceImpl
      || (typeof window !== 'undefined' && window.PaceEngine
          ? window.PaceEngine.checkInPace : null);
    if (typeof impl !== 'function' || !Array.isArray(list) || list.length < 2) {
      return { ok: false };
    }
    try {
      return impl(list, opts || {}) || { ok: false };
    } catch (_) {
      return { ok: false };
    }
  }

  /**
   * Move every record from ONE route key to another (returns how many moved).
   *
   * The bucket a reader asks for is derived from the trip's CURRENT `routeId`
   * (`RouteUiHelpers.activeRouteKey`), so anything that changes that id silently
   * moves which records the trip sees. The one automated case is the residue
   * reconcile (`js/trip-route-reconcile.mjs`), which drops an association a
   * trip is no longer on and must therefore carry the trip's check-ins with it
   * instead of orphaning them under the dropped route's key.
   *
   * The store is rewritten from its RAW array (not through loadCheckins, which
   * filters and sorts) so a record this API would reject is preserved rather
   * than deleted by a migration — only `routeKey` is touched, nothing else.
   * Writes through saveCheckins, so the write is announced like any other.
   *
   * @param {string} fromKey the bucket being vacated
   * @param {string} toKey the bucket the trip reads now
   * @param {Storage} [store] storage override (tests); defaults to localStorage
   * @returns {number} how many records moved (0 = nothing written)
   */
  function rekeyCheckins(fromKey, toKey, store) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st || fromKey == null || toKey == null) return 0;
    if (String(fromKey) === String(toKey)) return 0;
    var arr = null;
    try {
      var raw = st.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(parsed)) return 0;
      arr = parsed;
    } catch (_) { return 0; }
    var moved = 0;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i];
      if (e && typeof e === 'object' && String(e.routeKey) === String(fromKey)) {
        e.routeKey = String(toKey);
        moved++;
      }
    }
    if (!moved) return 0;
    saveCheckins(arr, st);
    return moved;
  }

  // ── Breaks (a logged pause on the trail) ──────────────────────────────
  //
  // A break is NOT a check-in. A check-in moves the trip's PROGRESS pointer and
  // feeds PaceEngine.checkInPace, so logging "I sat down for ten minutes" as one
  // would report the trip further along and slower than it is (user request:
  // "a way to check in a temporary stop or a break — we should log it"). A
  // break is its own route-scoped record:
  //
  //   td_trip_breaks = [ { routeKey, startedAt, endedAt?, lat?, lon? }, ... ]
  //
  // An absent `endedAt` means the break is STILL RUNNING — the same record then
  // carries its own length when it ends, so a surface needs no second store and
  // cannot report a pause it did not write.
  var BREAK_KEY = 'td_trip_breaks';
  var BREAK_MAX = 40;
  var BREAK_EVENT = 'td:trip-break';

  function _validBreak(rec) {
    return !!rec && typeof rec === 'object'
      && typeof rec.startedAt === 'number' && isFinite(rec.startedAt)
      && (rec.endedAt == null
        || (typeof rec.endedAt === 'number' && isFinite(rec.endedAt)));
  }

  function _breakRouteKey(rec) {
    return String(rec && rec.routeKey != null ? rec.routeKey : 'default');
  }

  /** Read + validate stored breaks (malformed/missing → []). */
  function loadBreaks(store, routeKey) {
    var raw = null;
    try { raw = store ? store.getItem(BREAK_KEY) : null; } catch (_) { raw = null; }
    var arr = [];
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) arr = parsed;
      } catch (_) { arr = []; }
    }
    arr = arr.filter(_validBreak);
    if (routeKey != null) {
      var wanted = String(routeKey);
      arr = arr.filter(function (e) { return _breakRouteKey(e) === wanted; });
    }
    arr.sort(function (a, b) { return a.startedAt - b.startedAt; });
    return arr;
  }

  /** Announce a break write so every reader re-reads the store. */
  function announceBreak() {
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
          && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent(BREAK_EVENT));
      }
    } catch (_) { /* no window events (Node tests) — non-fatal */ }
  }

  /** Persist the whole break list (capped) and announce the write. */
  function saveBreaks(list, store) {
    if (!store) return;
    if (!Array.isArray(list)) list = [];
    try {
      store.setItem(BREAK_KEY, JSON.stringify(list.slice(-BREAK_MAX)));
    } catch (_) { /* storage full/blocked — non-fatal */ }
    announceBreak();
  }

  /**
   * Start a break (returns a NEW list). Starting one while another is open on
   * the same route is refused: the open break IS the state, and a second start
   * would log two pauses where the user took one.
   */
  function recordBreak(list, entry) {
    if (!Array.isArray(list)) list = [];
    if (!entry || typeof entry !== 'object') return list;
    var t = Number(entry.startedAt != null ? entry.startedAt : entry.timestamp);
    if (!isFinite(t) || t <= 0) return list;
    var rec = {
      routeKey: String(entry.routeKey == null ? 'default' : entry.routeKey),
      startedAt: t
    };
    if (typeof entry.lat === 'number' && isFinite(entry.lat)
        && typeof entry.lon === 'number' && isFinite(entry.lon)) {
      rec.lat = entry.lat;
      rec.lon = entry.lon;
    }
    for (var i = list.length - 1; i >= 0; i--) {
      if (_validBreak(list[i]) && list[i].endedAt == null
          && _breakRouteKey(list[i]) === rec.routeKey) return list;
    }
    return list.concat([rec]).slice(-BREAK_MAX);
  }

  /**
   * End the OPEN break on a route (returns a NEW list; an untouched copy when
   * there is nothing open). `endedAt` never precedes `startedAt`, so a clock
   * that steps backwards cannot produce a negative pause.
   */
  function endBreak(list, routeKey, atMs) {
    if (!Array.isArray(list)) return list;
    var key = String(routeKey == null ? 'default' : routeKey);
    var t = Number(atMs);
    if (!isFinite(t) || t <= 0) return list;
    var out = list.slice();
    for (var i = out.length - 1; i >= 0; i--) {
      if (_validBreak(out[i]) && out[i].endedAt == null && _breakRouteKey(out[i]) === key) {
        out[i] = {
          routeKey: out[i].routeKey,
          startedAt: out[i].startedAt,
          endedAt: Math.max(t, out[i].startedAt),
          lat: out[i].lat,
          lon: out[i].lon
        };
        return out;
      }
    }
    return list;
  }

  /** The running break for a route, or null. */
  function activeBreak(list, routeKey) {
    if (!Array.isArray(list)) return null;
    var key = routeKey == null ? null : String(routeKey);
    for (var i = list.length - 1; i >= 0; i--) {
      var b = list[i];
      if (!_validBreak(b) || b.endedAt != null) continue;
      if (key != null && _breakRouteKey(b) !== key) continue;
      return b;
    }
    return null;
  }

  /**
   * The RUNNING break for a trip, in the words a surface can print — or null.
   *
   * ONE read for every surface that has to state a pause: the mission clock
   * (TimerWidget), the Active Trip hero, the roadmap's live step and the full
   * panel's stop timeline. Each of them used to resolve the trip's route key
   * itself and re-derive the label, which is four chances for the same pause to
   * be described four ways (the project's standing "one source of truth" rule).
   * The key comes from `RouteUiHelpers.activeRouteKey` — the same derivation the
   * break WRITE uses — so a reader can only ever see the bucket it wrote.
   *
   * `mins` is derived from the record's own stamp, never from the mission clock,
   * and never negative (a clock that steps backwards reports 0).
   *
   * @param {Storage} [store] storage override (tests); defaults to localStorage
   * @param {object} [draft] trip draft — only its routeId is consulted
   * @returns {{record: object, startedAt: number, clock: string, mins: number,
   *   label: string}|null}
   */
  function activeTripBreak(store, draft) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st) return null;
    var key = 'default';
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers
          && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
        key = window.RouteUiHelpers.activeRouteKey(draft || {});
      } else if (draft && draft.routeId) {
        key = String(draft.routeId);
      }
    } catch (_) { key = 'default'; }
    var rec = activeBreak(loadBreaks(st, key) || [], key);
    if (!rec || typeof rec.startedAt !== 'number' || !isFinite(rec.startedAt)) return null;
    var clock = '';
    try {
      var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
      if (tf && typeof tf.formatClock === 'function') {
        clock = tf.formatClock(rec.startedAt) || '';
      } else {
        clock = new Date(rec.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    } catch (_) { clock = ''; }
    if (!clock) return null;
    var mins = Math.max(0, Math.round((Date.now() - rec.startedAt) / 60000));
    return {
      record: rec,
      startedAt: rec.startedAt,
      clock: clock,
      mins: mins,
      label: '\u2615 On break since ' + clock + (mins > 0 ? ' \u00B7 ' + mins + ' min' : '')
    };
  }

  // ── ONE way to start or stop a pause ──────────────────────────
  // Two surfaces offer a break (the Trip Dialer's suggestion card and the Trip
  // Route card's rest toggle) and each used to repeat load → activeBreak →
  // end/record → save with its OWN routeKey derivation (audit 2026-11). That is
  // the same two-copies-one-operation shape that once let the planner and the
  // pack state different litres, so the write lives here now, beside the
  // `activeTripBreak` READER that already had this job.
  //
  // `nowMs` is injectable so a test can pin the clock instead of racing it.
  function _routeKeyOf(draft, explicit) {
    // A surface that already resolved its own bucket (the Trip Route card keeps
    // one for the row it renders) passes it, so the write can never land in a
    // different bucket than the reader beside it shows.
    if (explicit != null) return String(explicit);
    var key = 'default';
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers
          && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
        key = window.RouteUiHelpers.activeRouteKey(draft || {});
      } else if (draft && draft.routeId) {
        key = String(draft.routeId);
      }
    } catch (_) { key = 'default'; }
    return key;
  }

  /** Start a break, or end the running one. Returns the state AFTER the press
   *  (`{ open, record }`), or null when the store cannot be read/written. */
  function toggleTripBreak(store, draft, nowMs, routeKey) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st) return null;
    var key = _routeKeyOf(draft, routeKey);
    var list = loadBreaks(st, key) || [];
    var open = activeBreak(list, key);
    var at = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    var next = open
      ? endBreak(list, key, at)
      : recordBreak(list, { routeKey: key, startedAt: at });
    try { saveBreaks(next, st); } catch (_) { return null; }
    var nowOpen = activeBreak(next, key);
    return nowOpen ? { open: true, record: nowOpen } : { open: false, record: null };
  }

  /** End the running break, if any. Idempotent: a press with no break open
   *  changes nothing, so a surface that states a pause can always offer to
   *  close it without inventing one when the state has already moved on. */
  function endTripBreak(store, draft, nowMs, routeKey) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st) return null;
    var key = _routeKeyOf(draft, routeKey);
    var list = loadBreaks(st, key) || [];
    if (!activeBreak(list, key)) return { open: false, record: null };
    var at = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    try { saveBreaks(endBreak(list, key, at), st); } catch (_) { return null; }
    return { open: false, record: null };
  }

  var api = {
    deployedMs: deployedMs,
    STORAGE_KEY: STORAGE_KEY,
    MAX: MAX,
    EVENT: EVENT,
    announce: announce,
    loadCheckins: loadCheckins,
    saveCheckins: saveCheckins,
    recordCheckin: recordCheckin,
    removeCheckin: removeCheckin,
    updateCheckin: updateCheckin,
    removeBreak: removeBreak,
    paceSummary: paceSummary,
    waypointId: waypointId,
    tripStartMs: tripStartMs,
    sinceFilter: sinceFilter,
    RETURN_WP_ID: RETURN_WP_ID,
    currentWaypoint: currentWaypoint,
    isComplete: isComplete,
    // The ONE check-in writer (see the section above): every surface that
    // offers the action calls this, so one press is one record.
    checkIn: checkIn,
    rekeyCheckins: rekeyCheckins,
    // Breaks — a logged pause (see the section above): its own store because a
    // pause must never move the progress pointer or the pace math.
    BREAK_KEY: BREAK_KEY,
    BREAK_MAX: BREAK_MAX,
    BREAK_EVENT: BREAK_EVENT,
    loadBreaks: loadBreaks,
    saveBreaks: saveBreaks,
    recordBreak: recordBreak,
    endBreak: endBreak,
    activeBreak: activeBreak,
    activeTripBreak: activeTripBreak,
    toggleTripBreak: toggleTripBreak,
    endTripBreak: endTripBreak,
    // Resupply stops — the user's own plan (see the header): the raw store…
    RESUPPLY_KEY: RESUPPLY_KEY,
    RESUPPLY_MAX: RESUPPLY_MAX,
    RESUPPLY_EVENT: RESUPPLY_EVENT,
    loadResupplyStops: loadResupplyStops,
    saveResupplyStops: saveResupplyStops,
    toggleResupplyStop: toggleResupplyStop,
    isResupplyStop: isResupplyStop,
    resupplyStopIds: resupplyStopIds,
    // …and the two readers built on it: the leg-boundary derivation the plan
    // math consumes, and the whole per-trip lookup the surfaces render from.
    resupplyStopFractions: resupplyStopFractions,
    resupplyPlanFor: resupplyPlanFor,
    rekeyResupplyStops: rekeyResupplyStops,
    // Camp stops — the user's own sleep plan, its own store (see the section
    // above). Same shape and seam as the resupply tags, never the same key.
    CAMP_KEY: CAMP_KEY,
    CAMP_MAX: CAMP_MAX,
    CAMP_EVENT: CAMP_EVENT,
    loadCampStops: loadCampStops,
    saveCampStops: saveCampStops,
    toggleCampStop: toggleCampStop,
    isCampStop: isCampStop,
    campStopIds: campStopIds,
    rekeyCampStops: rekeyCampStops,
  };

  if (typeof window !== 'undefined') {
    // Sanctioned bridge (scripts/window-namespace-repo-baseline.json): the
    // The Trip Route card's check-in row, the AT hero band and the full panel
    // all read window.WaypointCheckins.
    window.WaypointCheckins = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
