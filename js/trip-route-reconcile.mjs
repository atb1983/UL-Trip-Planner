/**
 * js/trip-route-reconcile.mjs — the ONE-TIME data reconcile for a stored trip's
 * residue route association.
 * =============================================================================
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
 * ONE-TIME — and why the marker is only written when the sweep could JUDGE
 * ----------------------------------------------------------------------
 * `td_route_assoc_reconcile_v1` (value `'1'`) records that the sweep ran. It is
 * written ONLY when the sweep had a draft to judge AND a library to judge it
 * against; a boot with no draft, a malformed draft or an empty library leaves no
 * marker, so the next boot asks again instead of silently skipping the cleanup
 * forever. The rule itself is idempotent, so a lost marker costs one comparison.
 *
 * Persisted key: `td_route_assoc_reconcile_v1` — namespace `td_`, owner THIS
 * module, shape the string `'1'`, no migration (it describes a completed pass,
 * not user data), removal plan: deletable once no supported device can still be
 * on a build that predates the reconcile.
 *
 * Loaded by the shell bootstrap (`src/views/index-shell.html`) BEFORE
 * `globalMountShell()`, so the Active Trip reads a cleaned draft on the same
 * boot that corrects it. No window bridge: the caller imports this module.
 */

import { staleRouteAssociation, activeRouteKey } from './route-ui-helpers.mjs';

/** The stored trip draft (ActiveTripView's `AT_DRAFT_KEY`, the designer's `DESIGNER_DRAFT_KEY`). */
export const TRIP_DRAFT_KEY = 'td_shell_designer_draft';

/** The one-time marker. See the header for why it is conditional. */
export const RECONCILE_MARKER = 'td_route_assoc_reconcile_v1';

/**
 * Drop a stored trip's residue route association, once per device.
 *
 * Synchronous and total: every failure path returns a result object instead of
 * throwing (it runs in the boot path, where an uncaught error would cost the
 * app's whole startup).
 *
 * @param {{window?: object, force?: boolean}} [opts] `window` is injectable for
 *   tests; `force` ignores the marker (tools/tests only).
 * @returns {{ran: boolean, dropped: boolean, reason: string,
 *            routeId?: string, routeName?: string, sync?: string}}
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

  if (options.force !== true && read(RECONCILE_MARKER)) {
    return { ran: false, dropped: false, reason: 'already-reconciled' };
  }

  const raw = read(TRIP_DRAFT_KEY);
  if (!raw) return { ran: false, dropped: false, reason: 'no-draft' };
  let draft = null;
  try { draft = JSON.parse(raw); } catch (_) { draft = null; }
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return { ran: false, dropped: false, reason: 'malformed-draft' };
  }

  // The library has to be readable for the judgement to mean anything. An empty
  // one is NOT an answer ("the route is missing"), so the marker stays unwritten
  // and the next boot asks again.
  const routes = _readRoutes(win);
  if (!routes.length) return { ran: false, dropped: false, reason: 'no-library' };

  const verdict = staleRouteAssociation(draft);
  if (!verdict.stale) {
    write(RECONCILE_MARKER, '1');
    return { ran: true, dropped: false, reason: verdict.reason };
  }

  const cleaned = Object.assign({}, draft);
  delete cleaned.routeId;
  // The name goes only on evidence that it came from the dropped route.
  if (verdict.routeName && cleaned.routeName === verdict.routeName) delete cleaned.routeName;

  if (!write(TRIP_DRAFT_KEY, JSON.stringify(cleaned))) {
    // Nothing was changed, so nothing is recorded as done — the next boot
    // retries rather than leaving the residue in place forever.
    return { ran: false, dropped: false, reason: 'write-failed' };
  }

  // The check-in bucket is derived from `routeId` (`activeRouteKey`), so the
  // trip's own records have to move with the association or the reconcile would
  // silently hide the user's check-ins: every surface reads them by the key the
  // CLEANED draft now answers, and a record left under the dropped route's key
  // is invisible (still on the device, which is worse — the user's work reads as
  // gone). The store's owner does the surgery (`WaypointCheckins.rekeyCheckins`),
  // best-effort like everything else here.
  const checkinsMoved = _rekeyCheckins(win, verdict.routeId, activeRouteKey(cleaned));

  const sync = _pushCleanedDraft(win, cleaned);
  write(RECONCILE_MARKER, '1');
  return {
    ran: true,
    dropped: true,
    reason: verdict.reason,
    routeId: verdict.routeId,
    routeName: verdict.routeName,
    checkinsMoved: checkinsMoved,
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
