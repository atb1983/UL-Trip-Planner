// js/trip-distance.mjs
// =====================================================================
// ONE resolver for "how far was this trip", in KILOMETRES.
//
// Before this, the alias family (`km`, `distanceKm`, `distance`, and the nested
// `missionParams.distanceKm` / `missionParams.distance`) was resolved independently
// at ~24 sites across 11 files, in EIGHT different orders, with two different
// PREDICATES (audit D26). Nothing crashed and no fixture could tell: every test
// fixture gave each log exactly one alias, so `km`, `distanceKm` and `distance`
// were interchangeable in every test and only disagreed in production.
//
// The two halves of that defect, because they are different bugs:
//
//   1. ORDER. `TripHistoryWidget.mjs` resolved `km → distance → distanceKm` at
//      :229 and `distance → km` (dropping `distanceKm` entirely) at :347 — one
//      file disagreeing with itself, so a log carrying `{km: 12, distance: 40}`
//      rendered 12 km in a row and 40 km in the mini-preview total of the SAME
//      widget on the SAME mount.
//   2. PREDICATE. The two repositories used `log.km || log.distanceKm || …`, so a
//      stored `km: 0` read as ABSENT and fell through to `distanceKm`; the panels
//      used `typeof … === 'number'`, so `km: 0` was a value. Same record, two
//      answers. This module keeps 0 as a value: a measured zero distance is an
//      answer, and treating it as missing is how a logged 22 km trip becomes 0.
//
// ── Why this precedence ─────────────────────────────────────────────────────
//
// `km → distanceKm → distance → missionParams.distanceKm → missionParams.distance`.
//
// The spec proposed `km → distanceKm → missionParams.distanceKm → distance`, which
// puts a NESTED legacy field ahead of the plain one. That was not adopted, for two
// measured reasons:
//
//   - It is not the order most callers already use. This is the order at all five
//     HistoryPanel sites and, in `||` form, in BOTH repositories — so adopting it
//     changes no rendered number anywhere, which is what "behaviour-preserving"
//     requires of a migration.
//   - The archive WRITER (`ActiveTripView.atArchiveCompletedTrip`) resolves
//     `distance → tripDistance → missionParams.distance → missionParams.tripDistance`,
//     so a modern archived record carries the PLAIN `distance`. Preferring the
//     nested legacy field would let an old nested value outrank the field the
//     writer actually produces.
//
// ── Conflicts are reported, not resolved silently ───────────────────────────
//
// A record carrying two aliases with DIFFERENT values is a data problem, not
// something a reader should quietly paper over. `conflicts` returns them and
// `onConflict` is notified once per record, through the sanctioned logging seam
// (bare `console` is banned by `npm run audit:console`). The answer still comes
// back — the caller needs a number — but the disagreement becomes visible instead
// of being whichever `try` block ran first.
//
// ── This module RETURNS A NUMBER, never a string ────────────────────────────
//
// Six call sites SUM the value and three SORT by it; a formatted string would
// compare lexicographically and make `9` sort above `120`. Formatting belongs to
// `Units.formatDistance(km, { inKm: true })` at the render site.
//
// ── Why a `window` bridge and not an import ─────────────────────────────────
//
// `src/repositories/TripLogsRepository.mjs` looks like the natural home — the spec
// names it — but it is a server-only ESM class: it is attached to `context`/`globalThis`
// by `server/server.js:904` and NO file anywhere assigns `window.TripLogsRepository`,
// while every browser consumer reads exactly that. Its `getAll()` is also `async`
// and every browser call site treats it synchronously. So in the browser the
// repository is always `undefined` and the five-key localStorage cascade is the
// ONLY path — which is why "the three surfaces already use the repository" was true
// on paper and false at runtime.
//
// Consumers therefore resolve the bridge at CALL TIME: `HistoryPanel`,
// `GearOptimizerPanel`, `StatsPanel`, `AchievementsPanel`, `_shared-panel` and
// `TripHistoryWidget` are INLINED includes, and the build strips an inlined
// include's import lines (`npm run audit:inlined-imports`). `index-shell.html`
// loads this as a module script and the inlined consumers read the frozen bridge.
// A consumer that finds no bridge answers `null` and says so — it must NOT fall
// back to its own chain, because that fallback is the defect.

/**
 * The alias family, in precedence order. A reader must never re-declare this.
 * @type {ReadonlyArray<string>}
 */
const ALIASES = Object.freeze([
  'km',
  'distanceKm',
  'distance',
  'missionParams.distanceKm',
  'missionParams.distance',
  // Trailing aliases, kept because two callers resolve them and dropping them
  // would LOSE data rather than merely reorder it: the journal's "plan a similar
  // trip" seed prefers `estimatedDistance`, and JournalService falls back to
  // `tripDistance` (the name the archive writer also considers).
  'tripDistance',
  'estimatedDistance',
]);

function readPath(trip, path) {
  var dot = path.indexOf('.');
  if (dot === -1) return trip[path];
  var parent = trip[path.slice(0, dot)];
  if (!parent || typeof parent !== 'object') return undefined;
  return parent[path.slice(dot + 1)];
}

/**
 * The trip's distance in kilometres, or `null` when it carries none.
 *
 * `null` is a real answer and is deliberately not `0`: six callers sum the result
 * and three sort by it, so a missing distance must be distinguishable from a
 * measured zero. Callers that want a number for arithmetic pass
 * `{ fallback: 0 }`.
 *
 * @param {object|null|undefined} trip  a trip log / archived trip / day record
 * @param {{fallback?: number|null, onConflict?: function(string, object): void}} [opts]
 * @returns {number|null} kilometres
 */
export function tripDistanceKm(trip, opts) {
  opts = opts || {};
  if (!trip || typeof trip !== 'object') return opts.fallback !== undefined ? opts.fallback : null;

  var winner = null;
  var conflicts = null;
  for (var i = 0; i < ALIASES.length; i++) {
    var raw = readPath(trip, ALIASES[i]);
    // `typeof … === 'number' && isFinite` — NOT `||`. See the header: this is the
    // predicate half of D26, and it is the half that silently turned a logged
    // zero into another field's value.
    if (typeof raw !== 'number' || !isFinite(raw)) continue;
    if (winner === null) { winner = raw; continue; }
    if (raw === winner) continue;
    if (!conflicts) conflicts = [];
    conflicts.push({ alias: ALIASES[i], value: raw, winner: winner });
  }

  if (conflicts) {
    // Reported ONCE per record: a record with three disagreeing aliases is one
    // data problem, not three log lines. `opts` is never mutated — a caller that
    // reuses one options object across a loop must still get a report per record.
    var reported = false;
    if (typeof opts.onConflict === 'function') {
      opts.onConflict(conflicts, trip);
      reported = true;
    }
    if (!reported && typeof globalThis !== 'undefined') {
      var log = globalThis._Logger;
      if (log && typeof log.warn === 'function') {
        log.warn('[TripDistance] a trip record carries conflicting distance aliases ('
          + conflicts.length + '); the first in precedence order was used', {
            aliases: conflicts.map(function (c) { return c.alias; }),
            winner: winner,
          });
      }
    }
  }

  if (winner === null) return opts.fallback !== undefined ? opts.fallback : null;
  return winner;
}

/**
 * Every alias disagreement on a record, for a data scan. Empty when it agrees.
 * @returns {ReadonlyArray<{alias: string, value: number, winner: number}>}
 */
export function distanceConflicts(trip) {
  var found = [];
  var winner = null;
  if (trip && typeof trip === 'object') {
    for (var i = 0; i < ALIASES.length; i++) {
      var raw = readPath(trip, ALIASES[i]);
      if (typeof raw !== 'number' || !isFinite(raw)) continue;
      if (winner === null) { winner = raw; continue; }
      if (raw !== winner) found.push({ alias: ALIASES[i], value: raw, winner: winner });
    }
  }
  return Object.freeze(found);
}

/** The alias list, frozen — a caller may inspect it but never reorder it. */
export function distanceAliases() {
  return ALIASES;
}

const API = Object.freeze({
  km: tripDistanceKm,
  conflicts: distanceConflicts,
  aliases: distanceAliases,
  ALIASES: ALIASES,
});

// Published to BOTH `window` and `globalThis`, the dual-publish the two
// repositories already use (`UserStatsRepository`, `AchievementRepository` attach to
// both precisely so they load under Node as well as in a page). A window-only
// publication made every Node-hosted suite read "no bridge" — and a missing bridge
// answers the caller's fallback, so nine assertions reported "every trip is 0 km"
// instead of "the module was never loaded". Doing it here keeps it one change
// rather than twelve call-site guards.
if (typeof window !== 'undefined') window.TripDistance = API;
if (typeof globalThis !== 'undefined') globalThis.TripDistance = API;