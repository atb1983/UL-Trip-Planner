/**
 * TripEnvelopeService.mjs — resolve the trip weather ENVELOPE outside the
 * Trip Designer.
 * ===========================================================================
 *
 * THE PROBLEM THIS EXISTS TO SOLVE
 *
 * The envelope is the trip's OVERALL weather — coldest low, warmest high,
 * peak wind, route-wide hazards — sampled along the route and read at each
 * point's ETA day (js/views/trip-designer/envelope.mjs, pure; the bounded
 * fetch is `tdEnvFetchTripEnvelope` in environment.mjs).
 *
 * It was resolved in exactly one place: the Trip Designer's environment
 * inspector mount (js/views/trip-designer/inspector.mjs). So the answer only
 * existed while the user was looking at the designer, yet THREE surfaces read
 * it as a general fact about the trip:
 *
 *   - GearPackCore._envelopeTripHazard() — widens the gear pack's weather band
 *     by the route-wide worst hour (the reason a windy day 3 must widen the
 *     pack even when departure is calm);
 *   - WeatherTimelineWidget — the per-route-day slices;
 *   - the designer's own Conditions card.
 *
 * A user who never opened the designer got a gear pack built from the
 * ORIGIN's weather alone, with no route-wide hazards at all — the gear
 * checklist silently answered a narrower question than the one it claims to
 * answer. That is the defect.
 *
 * WHY A SERVICE AND NOT A SECOND CALL SITE
 *
 * The resolution itself is NOT reimplemented here. The designer already owns
 * it, guards it (a per-trip signature so re-renders do not refetch), and
 * publishes it to the ONE place every reader looks (`window.__tdTripEnvelope`).
 * This service's whole job is the missing half: turning "a trip" into the
 * envelope state that owner expects, and calling it at a boot. A second copy of
 * the sampling, clustering or aggregation rules is exactly the drift this repo
 * keeps meeting — so there is none.
 *
 * WHY IT IS REACHABLE OUTSIDE THE DESIGNER
 *
 * `js/views/trip-designer/mount.mjs` is imported by the MAIN shell
 * (src/views/index-shell.html), not by the designer route, so `environment.mjs`
 * and `envelope.mjs` have always been evaluated at app boot. That is why this
 * service calls the existing owner rather than moving it: moving the fetch
 * would have been a much larger change for no additional guarantee, and the
 * owner is already loaded everywhere the service runs.
 *
 * THE CONTRACT
 *
 * `resolveTripEnvelopeForTrip(trip)` returns a Promise (never throws). It is a
 * NO-OP — resolving to null, changing nothing — when:
 *   - there is no trip, or no usable route geometry. The envelope samples
 *     spread along a route; a trip without one has no envelope to state, and
 *     inventing one from the origin would be a second, disagreeing answer;
 *   - the fetch owner is not present (offline bootstrap, test sandbox);
 *   - the trip's window is entirely past the forecast horizon, where the owner
 *     answers with labelled seasonal normals and no network call.
 *
 * Because the owner's own signature guard makes a repeat call for the SAME
 * trip free, calling this on every boot is safe: a dashboard → Active Trip
 * navigation costs one extra guard check, not a refetch.
 *
 * WHAT PUBLISHES
 *
 * `window.__tdTripEnvelope`, unchanged. This service does not introduce a
 * second store or a new global — the readers already have one answer to read,
 * and now it is populated wherever the app boots.
 */

import { readActiveRouteWaypoints } from '/js/route-ui-helpers.mjs';

/** Fields a draft may spell the trip duration under (AGENTS.md §1 shape rules). */
function _durationDays(trip) {
  var n = Number(trip && trip.durationDays);
  if (isFinite(n) && n > 0) return n;
  var nights = Number(trip && trip.nights);
  if (isFinite(nights) && nights > 0) return nights + 1;
  var hrs = Number(trip && trip.durationHours);
  if (isFinite(hrs) && hrs > 0) return Math.max(1, Math.ceil(hrs / 24));
  return 1;
}

/** Whole-day start date in the `YYYY-MM-DD` form `Date.parse` is happy with. */
function _startDate(trip) {
  var raw = trip && trip.startDate;
  if (!raw) return '';
  var ms = Date.parse(raw);
  if (isFinite(ms)) return raw;
  var d = new Date(raw);
  if (isNaN(d.getTime())) return '';
  var mm = String(d.getMonth() + 1);
  var dd = String(d.getDate());
  return d.getFullYear() + '-' + (mm.length < 2 ? '0' + mm : mm)
    + '-' + (dd.length < 2 ? '0' + dd : dd);
}

/**
 * The state shape the envelope owner reads, from a trip draft.
 *
 * This is the ONLY part that is genuinely new: the owner's contract is a
 * designer `state` object carrying `routeWaypoints`, and every other caller
 * of it is inside the designer holding exactly that. The route is resolved
 * through the SAME seam the Active Trip's own waypoint readers use
 * (`readActiveRouteWaypoints`, which resolves `draft.routeId` against the
 * saved-route store and never synthesizes a route that does not exist), so the
 * envelope samples the same geometry the map draws and the check-ins are scoped
 * to — one route, one answer.
 *
 * Returns null when there is nothing honest to sample.
 */
export function envelopeStateForTrip(trip) {
  if (!trip || typeof trip !== 'object') return null;
  var waypoints = [];
  try {
    waypoints = readActiveRouteWaypoints(trip, trip.routeWaypoints) || [];
  } catch (_) { waypoints = []; }
  var usable = [];
  for (var i = 0; i < waypoints.length; i++) {
    var w = waypoints[i];
    if (!w) continue;
    var lat = Number(w.lat != null ? w.lat : w.latitude);
    var lon = Number(w.lon != null ? w.lon : w.lng != null ? w.lng : w.longitude);
    if (!isFinite(lat) || !isFinite(lon)) continue;
    usable.push({
      lat: lat, lon: lon,
      name: w.name || w.label || '',
      pointType: w.pointType || w.type || null
    });
  }
  if (!usable.length) return null;
  var start = _startDate(trip);
  return {
    routeWaypoints: usable,
    startDate: start,
    durationDays: _durationDays(trip),
    routeId: trip.routeId || '',
    destination: trip.destination || trip.origin || ''
  };
}

/**
 * The ONE announcement that the envelope landed.
 *
 * The envelope resolves asynchronously (one cached forecast per cluster), so
 * every surface that mounts at boot has already read `null` by the time the
 * answer exists. Without a signal they would keep rendering the pre-envelope
 * answer until something unrelated forced a remount — which is the same
 * "the surface did not update" shape as the defect this service exists to fix,
 * one level up.
 *
 * It is its own event rather than a `weather:updated` piggyback: that event
 * means "the ORIGIN's forecast changed", and the envelope is a different fact
 * about a different set of places. A surface that repaints on the wrong signal
 * cannot tell the two apart, and the envelope arrives far less often than the
 * origin forecast does.
 */
export var TRIP_ENVELOPE_EVENT = 'td:weather-envelope-updated';

function _announce(env) {
  try {
    if (typeof window === 'undefined' || typeof window.CustomEvent !== 'function') return;
    window.dispatchEvent(new window.CustomEvent(TRIP_ENVELOPE_EVENT, { detail: { envelope: env || null } }));
  } catch (_) { /* a surface with no event seam still reads the value on its next render */ }
}

/**
 * Resolve (or re-read) the trip's envelope. Never throws; always returns a
 * Promise so a boot can fire-and-forget it.
 *
 * `opts.forceRefresh` passes through to the owner, which is how the designer's
 * ↻ control re-reads; ordinary boots leave it false and ride the owner's
 * per-trip signature guard.
 *
 * Announces `td:weather-envelope-updated` whenever it ends up with an envelope,
 * including the cached-return path — a boot that reads an already-resolved
 * answer still repaints its readers, because those readers were mounted after
 * the original fetch and have never seen it.
 */
export function resolveTripEnvelopeForTrip(trip, opts) {
  return new Promise(function (resolve) {
    try {
      var owner = globalThis.tdEnvFetchTripEnvelope;
      if (typeof owner !== 'function') { resolve(null); return; }
      var state = envelopeStateForTrip(trip);
      if (!state) { resolve(null); return; }
      Promise.resolve(owner(state, opts || {})).then(function (env) {
        if (env) _announce(env);
        resolve(env || null);
      }, function () { resolve(null); });
    } catch (_) { resolve(null); }
  });
}

/**
 * The envelope as it stands right now, or null. The reader every consumer
 * should prefer over touching `window.__tdTripEnvelope` directly: it keeps
 * the "one published answer" rule in one place instead of spreading the raw
 * global read across the tree.
 */
export function readTripEnvelope() {
  try {
    var env = (typeof globalThis !== 'undefined') ? globalThis.__tdTripEnvelope : null;
    return (env && typeof env === 'object') ? env : null;
  } catch (_) { return null; }
}

// ── The window bridge ───────────────────────────────────────────────────
// ActiveTripView.mjs and DashboardView.mjs are include-pipeline classic
// scripts with no ESM imports at all (AGENTS.md §4.6 / the shell README's
// "Known Gotcha"), so this service is reached the same way every other shared
// service is: one published global, named in
// scripts/window-namespace-repo-baseline.json, read at CALL time so include
// order cannot become a dependency.
//
// ONE global, not two: `stateForTrip` is exposed as a property of the same
// function rather than a second bridge, because it is the same owner's
// question and a second name would be a second thing to keep allowlisted.
try {
  if (typeof window !== 'undefined') {
    window.TripEnvelope = resolveTripEnvelopeForTrip;
    window.TripEnvelope.stateForTrip = envelopeStateForTrip;
    window.TripEnvelope.read = readTripEnvelope;
    window.TripEnvelope.EVENT = TRIP_ENVELOPE_EVENT;
  }
} catch (_) { /* no window (Node harness) — the ESM exports still work */ }