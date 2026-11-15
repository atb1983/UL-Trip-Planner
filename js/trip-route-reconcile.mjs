/**
 * js/trip-route-reconcile.mjs — the ONE-TIME data reconcile for a stored trip's
 * residue routes (the library ASSOCIATION and the INLINE calculated record).
 * =============================================================================
 *
 * ONE RULE, TWO FIELDS. A trip can carry two different remembered routes, and
 * each is a claim about where the trip goes that can outlive the points it was
 * made for:
 *
 *   · `draft.routeId` — the LIBRARY route the user loaded (a standing claim,
 *     because it deliberately survives a reopen), judged by
 *     `RouteUiHelpers.staleRouteAssociation`; and
 *   · `draft.route` — the INLINE record the Calculate action derived from the
 *     trip's own chain (user request 2026-09-21: "extend the one-time reconcile
 *     to a stored trip's inline calculated route, so a draft whose persisted
 *     route no longer matches its own points stops charting it"), judged by
 *     `RouteUiHelpers.staleInlineRoute`.
 *
 * Both are derived/claimed from the trip's chain, both outrank that chain in
 * `resolveActiveRoute` (the inline branch is read before the association and
 * before the itinerary), and both therefore CHART THE WRONG LINE when the trip
 * has moved on. The read path is guarded for each (`_savedRouteDescribesChain`,
 * `staleInlineRoute`) and this module is the DATA correction behind both.
 *
 * The problem this closes (user request, 2026-09-21: "add a one-time reconcile
 * that drops a stored trip's route association when it no longer describes the
 * trip's own points, so existing drafts stop carrying residue"):
 *
 *   A trip REMEMBERS the library route the user loaded by storing `routeId` on
 *   its draft, and that association deliberately outlives a reopen so a
 *   re-save keeps it. A trip edited past that route therefore keeps naming a
 *   route it is no longer on, and `draft.routeId` is a STANDING CLAIM about
 *   where the trip goes. The READ path was fixed first
 *   (`RouteUiHelpers.resolveActiveRoute` rule 4 now honours the association only
 *   while `_savedRouteDescribesChain` agrees), which stopped the wrong route
 *   being DRAWN — but the stored draft still carried it, so the DATA was wrong
 *   for the surfaces that read the draft itself: the trip route record's name
 *   (`buildTripRoute` falls back to `st.routeName`), the designer's applied-route
 *   chip, and any future reader that trusts the field.
 *
 * This module is that correction, run ONCE per device at shell boot.
 *
 * WHAT IT DOES — one rule, applied to the stored draft
 * ---------------------------------------------------
 * `RouteUiHelpers.staleRouteAssociation(draft)` answers whether the association
 * is residue, and it is deliberately conservative: it says "stale" only when the
 * library route EXISTS and at least one of its ends provably disagrees with the
 * trip's own placed points (~5 km tolerance, the same rule the read path uses —
 * one owner, `js/route-ui-helpers.mjs`). A missing route, an unplaced start, an
 * empty chain or a route with no comparable ends all keep the association,
 * because absence is not evidence: the route library is device-local
 * (`td_saved_routes`), so an empty library must never delete a valid reference.
 *
 * When it is residue, the draft loses `routeId` — and `routeName` too, but only
 * when the draft's name is byte-equal to the DROPPED route's own name (the proof
 * that the name came from that route). Leaving it would let the trip's
 * synthesized route introduce itself under the dropped route's name.
 *
 * `RouteUiHelpers.staleInlineRoute(draft)` is the same judgement one field over:
 * the inline record's placed waypoints must still match the chain it was derived
 * from (`orderedTripPoints` — the very projection the Calculate action routed and
 * stored), same length and every point within the shared tolerance. Length counts
 * because the record is a SNAPSHOT: a calculated polyline still running through
 * a stop the trip dropped is residue even though both ends agree. Residue loses
 * `draft.route` — the whole record, name and geometry together (`route.name`
 * lives on the record, so there is no second field to reconcile). No check-in
 * surgery is needed for this half: an inline record carries no id, so it never
 * took part in `activeRouteKey` and its removal cannot move the trip's bucket.
 * Unjudgeable (an unplaced start, a chain too short to compare) keeps it — the
 * comparison would shift or vanish, so it is not evidence.
 *
 * WHAT IT WRITES — the same three places the designer's own save reaches
 * ---------------------------------------------------------------------
 *   1. the local draft (`td_shell_designer_draft`, the key ActiveTripView reads
 *      as `AT_DRAFT_KEY` and the designer as `DESIGNER_DRAFT_KEY`);
 *   2. the server copy, through the SAME seam the designer uses —
 *      `API.rpc('saveTripDraft', 'active', draft)` online, and the durable
 *      `OfflineOutbox` ('trip.save', idempotency key `trip.save::active`) when
 *      offline, so the correction survives to reconnect instead of being lost;
 *   3. the per-user scoped `getTripDraft` cache, so a fresh device hydrating the
 *      trip offline hydrates the CLEANED draft.
 *
 * It also CARRIES THE TRIP'S CHECK-INS. The bucket every check-in surface reads
 * is derived from `routeId` (`RouteUiHelpers.activeRouteKey`), so dropping the
 * association without moving them would hide the user's own records: they would
 * still be on the device, under a key nothing asks for any more, and the trip
 * would read as if it had never moved. `WaypointCheckins.rekeyCheckins` (the
 * store's owner) moves them to the key the cleaned draft answers.
 *
 * It never reports to the user and never throws: it is a repair, not a user
 * action, and a failure must leave the app exactly as it was.
 *
 * ONE-TIME — and why each marker is only written when its half could JUDGE
 * ----------------------------------------------------------------------
 * `td_route_assoc_reconcile_v1` (value `'1'`) records that the ASSOCIATION half
 * ran. It is written ONLY when the sweep had a draft to judge AND — for a draft
 * that actually names a route — a library to judge it against; a boot with no
 * draft, a malformed draft, or an association whose library is empty leaves no
 * marker, so the next boot asks again instead of silently skipping the cleanup
 * forever. (A draft with no association is judged on its own: there is nothing a
 * missing library could add.)
 *
 * `td_route_inline_reconcile_v1` (value `'1'`) records the INLINE half, and it
 * is a SEPARATE key for a reason that is not cosmetic: the association pass has
 * already shipped, so its marker is burned on every device that ran it — reusing
 * it would make the inline cleanup skip exactly the drafts it was written for.
 * The inline half needs no library (it carries its own chain), so "no inline
 * record" IS a verdict and is marked; only a comparison that cannot be made
 * (`unplaced-start`, `not-comparable`) stays unjudged, since placing the start
 * later turns the same draft judgeable.
 *
 * The rule itself is idempotent, so a lost marker costs one comparison. A failed
 * local write marks NEITHER half: nothing was changed, so nothing is recorded as
 * done.
 *
 * Persisted keys: `td_route_assoc_reconcile_v1` and `td_route_inline_reconcile_v1`
 * — namespace `td_`, owner THIS module, shape the string `'1'`, no migration
 * (they describe a completed pass, not user data), removal plan: deletable once
 * no supported device can still be on a build that predates the reconcile.
 *
 * Known gap, and what covers it: this sweep reads the LOCAL draft once per
 * device, so a residue record that arrives LATER — a draft hydrated from the
 * server on another device — is not visited by it. The read-path guards are the
 * half that covers that case; the sweep exists so the stored DATA stops being
 * wrong, and the read guards exist so nothing wrong is ever drawn from it.
 *
 * Loaded by the shell bootstrap (`src/views/index-shell.html`) BEFORE
 * `globalMountShell()`, so the Active Trip reads a cleaned draft on the same
 * boot that corrects it. No window bridge: the caller imports this module.
 */

import { staleRouteAssociation, staleInlineRoute, activeRouteKey } from './route-ui-helpers.mjs';

/** The stored trip draft (ActiveTripView's `AT_DRAFT_KEY`, the designer's `DESIGNER_DRAFT_KEY`). */
export const TRIP_DRAFT_KEY = 'td_shell_designer_draft';

/** The one-time marker for the LIBRARY-association half. See the header. */
export const RECONCILE_MARKER = 'td_route_assoc_reconcile_v1';

/**
 * The one-time marker for the INLINE half (`draft.route`).
 *
 * A SEPARATE key on purpose: the association pass already ran on devices that
 * carry this build, so its marker is burned — reusing it would skip the inline
 * cleanup on exactly the drafts that need it.
 */
export const INLINE_RECONCILE_MARKER = 'td_route_inline_reconcile_v1';

/**
 * Drop a stored trip's residue route association, once per device.
 *
 * Synchronous and total: every failure path returns a result object instead of
 * throwing (it runs in the boot path, where an uncaught error would cost the
 * app's whole startup).
 *
 * @param {{window?: object, force?: boolean}} [opts] `window` is injectable for
 *   tests; `force` ignores both markers (tools/tests only).
 * @returns {{ran: boolean, repaired: boolean,
 *            dropped: boolean, inlineDropped: boolean,
 *            reason: string, routeId?: string, routeName?: string,
 *            inlineReason: string, inlineName?: string,
 *            checkinsMoved?: number, sync: string}}
 *   `dropped` is the ASSOCIATION half and `inlineDropped` the inline one;
 *   `repaired` is either. `reason`/`routeId`/`routeName` describe the
 *   association verdict and `inlineReason`/`inlineName` the inline one, so a
 *   caller can report which field was cleaned without re-deriving it.
 */
export function reconcileTripRouteAssociation(opts) {
  const options = opts || {};
  const win = options.window || (typeof window !== 'undefined' ? window : null);
  if (!win || !win.localStorage) return { ran: false, dropped: false, reason: 'no-storage' };

  const storage = win.localStorage;
  const read = (key) => {
    try { return storage.getItem(key); } catch (_) { return null; }
  };
  const write = (key, value) => {
    try { storage.setItem(key, value); return true; } catch (_) { return false; }
  };

  const assocPending = options.force === true || !read(RECONCILE_MARKER);
  const inlinePending = options.force === true || !read(INLINE_RECONCILE_MARKER);
  if (!assocPending && !inlinePending) {
    return { ran: false, repaired: false, dropped: false, inlineDropped: false, reason: 'already-reconciled' };
  }

  const raw = read(TRIP_DRAFT_KEY);
  if (!raw) return { ran: false, repaired: false, dropped: false, inlineDropped: false, reason: 'no-draft' };
  let draft = null;
  try { draft = JSON.parse(raw); } catch (_) { draft = null; }
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return { ran: false, repaired: false, dropped: false, inlineDropped: false, reason: 'malformed-draft' };
  }

  // ── The LIBRARY-association half ────────────────────────────────────────
  // The library is needed only to judge an association that EXISTS: an empty
  // one is NOT an answer to "the route is missing", so a draft that names a
  // route leaves the marker unwritten and the next boot asks again. A draft with
  // no association has nothing the library could tell us, so it is judged.
  const needsLibrary = !!draft.routeId;
  const routes = needsLibrary ? _readRoutes(win) : [];
  const assocState = !assocPending ? 'done'
    : ((needsLibrary && !routes.length) ? 'unjudged' : 'judged');
  const verdict = staleRouteAssociation(draft);

  // ── The INLINE half (`draft.route`) ─────────────────────────────────────
  // A calculated route is derived from the trip's chain, so a stored draft that
  // was edited past it still carries geometry the trip is no longer on — and
  // `resolveActiveRoute` reads it BEFORE the association and the itinerary, so
  // it silently won the chart (user report: the Active Trip's elevation card
  // charting a `Waypoint 1 → Waypoint 2` library route over a trip whose WHERE
  // pair read malagon → madrid). `staleInlineRoute` is the same rule as the
  // association's, one field over.
  //
  // It needs no library: unlike the association (which is a claim about a route
  // that must EXIST to be judged), the inline record carries its own chain, so
  // "no record" is a complete answer and the marker may be written. Only a
  // comparison that CANNOT be made (`unplaced-start`, `not-comparable`) stays
  // unjudged, because placing the start later — or a chain growing a second
  // point — turns the same draft judgeable and the next boot should ask again.
  const inlineVerdict = staleInlineRoute(draft);
  const inlineState = !inlinePending ? 'done'
    : ((inlineVerdict.reason === 'unplaced-start' || inlineVerdict.reason === 'not-comparable')
      ? 'unjudged' : 'judged');

  // A half that is already done must not act: its verdict is read for the
  // result object, but the marker is the thing that says the decision was
  // already applied (and the draft may have moved on since — a later, VALID
  // association must never be dropped because an old boot decided differently).
  const assocStale = assocState !== 'done' && verdict.stale;
  const inlineStale = inlineState !== 'done' && inlineVerdict.stale;

  const cleaned = Object.assign({}, draft);
  if (assocStale) {
    delete cleaned.routeId;
    // The name goes only on evidence that it came from the dropped route.
    if (verdict.routeName && cleaned.routeName === verdict.routeName) delete cleaned.routeName;
  }
  // Dropping the inline record needs no companion surgery: it carries no id, so
  // it never took part in `activeRouteKey` — the check-in bucket is unchanged by
  // its removal (the association's, which is, is moved below).
  if (inlineStale) delete cleaned.route;
  const repaired = !!(assocStale || inlineStale);

  if (repaired && !write(TRIP_DRAFT_KEY, JSON.stringify(cleaned))) {
    // Nothing was changed, so nothing is recorded as done — the next boot
    // retries rather than leaving the residue in place forever.
    return { ran: false, repaired: false, dropped: false, inlineDropped: false, reason: 'write-failed' };
  }

  // The check-in bucket is derived from `routeId` (`activeRouteKey`), so the
  // trip's own records have to move with the association or the reconcile would
  // silently hide the user's check-ins: every surface reads them by the key the
  // CLEANED draft now answers, and a record left under the dropped route's key
  // is invisible (still on the device, which is worse — the user's work reads as
  // gone). The store's owner does the surgery (`WaypointCheckins.rekeyCheckins`),
  // best-effort like everything else here.
  let checkinsMoved;
  let stopsMoved;
  let campsMoved;
  if (assocStale) {
    checkinsMoved = _rekeyCheckins(win, verdict.routeId, activeRouteKey(cleaned));
    // Resupply stops are route-scoped by the SAME key and are the INPUT to the
    // plan the user reads, so they move with the association for the same
    // reason check-ins do: left behind, the trip's tags look like they were
    // never made and the plan silently reverts to the app's derived legs.
    stopsMoved = _rekeyResupplyStops(win, verdict.routeId, activeRouteKey(cleaned));
    // Camp marks are route-scoped by the same key and are just as invisible
    // when the bucket moves: the user's own sleep plan would read as never
    // made. Best-effort, like the two above.
    campsMoved = _rekeyCampStops(win, verdict.routeId, activeRouteKey(cleaned));
  }

  const sync = repaired ? _pushCleanedDraft(win, cleaned) : 'none';

  // Each half records its own completion, and only when it actually reached a
  // verdict: an unjudged half asks again next boot instead of skipping forever.
  if (assocState !== 'done' && assocState === 'judged') write(RECONCILE_MARKER, '1');
  if (inlineState !== 'done' && inlineState === 'judged') write(INLINE_RECONCILE_MARKER, '1');

  return {
    ran: true,
    repaired: repaired,
    dropped: assocStale,
    inlineDropped: inlineStale,
    reason: verdict.reason,
    routeId: verdict.routeId,
    routeName: verdict.routeName,
    inlineReason: inlineVerdict.reason,
    inlineName: inlineVerdict.name,
    checkinsMoved: checkinsMoved,
    stopsMoved: stopsMoved,
    campsMoved: campsMoved,
    sync: sync
  };
}

/**
 * Carry the trip's check-ins from the dropped route's bucket to the one the
 * cleaned draft reads. Returns how many moved (0 when there is nothing to do,
 * which is the ordinary case for a trip that never checked in).
 */
function _rekeyCheckins(win, fromKey, toKey) {
  try {
    const C = win.WaypointCheckins;
    if (!C || typeof C.rekeyCheckins !== 'function') return 0;
    return C.rekeyCheckins(fromKey, toKey, win.localStorage) || 0;
  } catch (_) { return 0; }
}

/**
 * The resupply half of the same surgery (tagged stops ride the route key with
 * the check-ins). Best-effort: a window whose store predates the API moves
 * nothing rather than failing the reconcile.
 */
function _rekeyResupplyStops(win, fromKey, toKey) {
  try {
    const C = win.WaypointCheckins;
    if (!C || typeof C.rekeyResupplyStops !== 'function') return 0;
    return C.rekeyResupplyStops(fromKey, toKey, win.localStorage) || 0;
  } catch (_) { return 0; }
}

/** The camp-mark half of the same surgery (see _rekeyResupplyStops). */
function _rekeyCampStops(win, fromKey, toKey) {
  try {
    const C = win.WaypointCheckins;
    if (!C || typeof C.rekeyCampStops !== 'function') return 0;
    return C.rekeyCampStops(fromKey, toKey, win.localStorage) || 0;
  } catch (_) { return 0; }
}

/**
 * The saved-route library, through the ONE reader every other surface uses
 * (`RouteUiHelpers.readSavedRoutes` → the live panel, else `td_saved_routes`).
 * A window that cannot answer reads no routes, which leaves the sweep unmarked
 * rather than letting it delete anything blind.
 */
function _readRoutes(win) {
  try {
    if (win.RouteUiHelpers && typeof win.RouteUiHelpers.readSavedRoutes === 'function') {
      return win.RouteUiHelpers.readSavedRoutes() || [];
    }
  } catch (_) { /* fall through to storage */ }
  try {
    const raw = win.localStorage.getItem('td_saved_routes');
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) { return []; }
}

/**
 * Correct the server copy, exactly the way the designer's own save does it, and
 * refresh the per-user `getTripDraft` cache so a fresh device hydrates the
 * cleaned draft offline. Best-effort in every direction: the local draft is
 * already correct, so a failed upload is a delayed sync, never a lost repair.
 *
 * @returns {'pushed'|'queued'|'none'} how the correction is travelling
 */
function _pushCleanedDraft(win, draft) {
  let online = true;
  try {
    if (win.ConnectionMonitor && typeof win.ConnectionMonitor.getSnapshot === 'function') {
      online = win.ConnectionMonitor.getSnapshot().status !== 'offline';
    } else if (typeof win.navigator !== 'undefined' && win.navigator && win.navigator.onLine === false) {
      online = false;
    }
  } catch (_) { online = true; }

  const canRpc = !!(win.API && typeof win.API.rpc === 'function');
  const canQueue = !!(win.OfflineOutbox && typeof win.OfflineOutbox.enqueue === 'function');
  let how = 'none';

  if (online && canRpc) {
    how = 'pushed';
    try { win.API.rpc('saveTripDraft', 'active', draft).catch(function () { /* fail-closed offline write */ }); } catch (_) { /* ignore */ }
  } else if (canQueue) {
    // Same kind + idempotency key as the designer's own offline save, so a
    // queued correction and a queued user save collapse into one item
    // (last-writer-wins) instead of replaying two drafts.
    how = 'queued';
    try {
      win.OfflineOutbox.enqueue('trip.save', ['active', draft], { idempotencyKey: 'trip.save::active' })
        .catch(function () { /* quota — the local draft is still correct */ });
    } catch (_) { how = 'none'; }
  }

  try {
    if (online && win.AppCache && typeof win.AppCache.put === 'function'
        && typeof win.AppCache.isUserScoped === 'function' && win.AppCache.isUserScoped()) {
      win.AppCache.put('getTripDraft', 'active', draft, 21600);
    }
  } catch (_) { /* best-effort */ }

  return how;
}
