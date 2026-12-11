/**
 * js/trip-lap-timer.mjs — the trip's LAP clock
 * ============================================================================
 * ONE answer to "how long is the lap I am walking", derived from records the
 * trip already keeps:
 *
 *   • the trip START (`draft.tripStartAt` / `startDate` / `start`);
 *   • the CHECK-INS on the route (`td_wp_checkins`, owned by
 *     js/waypoint-checkins.mjs) — every check-in ENDS a lap and starts the
 *     next one, so the reason a lap began is the place it began at;
 *   • the BREAKS (`td_trip_breaks`, same owner) — a lap is PAUSED while a
 *     break is open and the break's minutes are not part of any lap (a rest is
 *     not walking).
 *
 * The lap log is not a page-local gadget: `persistTripLaps` writes it into the
 * trip record as the `laps` gate section (`draft.tripGate.sections.laps`, see
 * js/trip-gate.mjs), so an export, an archived trip or a second device reads
 * the same laps the hero clock showed.
 *
 * Every function is pure over its inputs (`nowMs` is injectable) — the storage
 * facade at the bottom is the only part that reads a store, and it reads it
 * through the OWNER's API rather than parsing its keys here.
 */
'use strict';

export const TRIP_LAP_MAX = 200;

function _num(value) {
  const n = Number(value);
  return isFinite(n) ? n : 0;
}

function _text(value) {
  return (value == null) ? '' : String(value).trim();
}

/** The trip's start in ms, however the draft spells it (0 when unset). */
export function tripStartMs(draft) {
  const d = draft || {};
  const raw = d.tripStartAt || d.startDate || d.start;
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number') return isFinite(raw) ? raw : 0;
  const ms = Date.parse(String(raw));
  return isFinite(ms) ? ms : 0;
}

/** The route bucket a lap belongs to — the same key the stores are scoped by. */
export function tripLapRouteKey(draft) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
      return String(window.RouteUiHelpers.activeRouteKey(draft || {}));
    }
  } catch (_) { /* fall through to the draft's own id */ }
  const d = draft || {};
  return String(d.routeId || d.routeKey || d.id || 'default');
}

/** Merge the break list into sorted intervals clipped to the trip's window. */
function _breakIntervals(breaks, nowMs) {
  const out = [];
  for (const raw of Array.isArray(breaks) ? breaks : []) {
    const start = _num(raw && raw.startedAt);
    if (!(start > 0)) continue;
    const ended = _num(raw && raw.endedAt);
    // `endedAt` missing/0 means the break is STILL OPEN: the lap is frozen at
    // the moment the rest began.
    out.push({ start, end: ended > start ? ended : 0 });
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

function _overlap(fromMs, toMs, interval, nowMs) {
  const end = interval.end > 0 ? interval.end : nowMs;
  return Math.max(0, Math.min(toMs, end) - Math.max(fromMs, interval.start));
}

/** Walking time between two stamps, with every break inside the window removed. */
function _runningMs(fromMs, toMs, intervals, nowMs) {
  if (!(toMs > fromMs)) return 0;
  let ms = toMs - fromMs;
  for (const interval of intervals) {
    if (interval.start >= toMs) continue;
    if (interval.end > 0 && interval.end <= fromMs) continue;
    ms -= _overlap(fromMs, toMs, interval, nowMs);
  }
  return Math.max(0, Math.round(ms));
}

/**
 * The lap clock, derived.
 *
 * @param {object} input
 * @param {number} input.startMs   when the trip started
 * @param {Array}  [input.checkins] `{ timestamp, name?, wpId? }` rows
 * @param {Array}  [input.breaks]   `{ startedAt, endedAt? }` rows
 * @param {number} [input.nowMs]    injectable clock
 * @returns {{ok: boolean, startedAt: number, nowMs: number, paused: boolean,
 *   pausedSince: number, lapMs: number, totalMs: number, laps: Array}}
 */
export function deriveLaps(input) {
  const src = input || {};
  const nowMs = _num(src.nowMs) || Date.now();
  const startMs = _num(src.startMs);
  const base = {
    ok: false,
    startedAt: startMs > 0 ? startMs : 0,
    nowMs,
    paused: false,
    pausedSince: 0,
    lapMs: 0,
    totalMs: 0,
    laps: [],
  };
  if (!(startMs > 0) || nowMs < startMs) return base;

  // Every check-in is a LAP BOUNDARY: it ends the lap the walker was on and
  // starts the next one at the place they just reached.
  const boundaries = [{ at: startMs, reason: 'start', place: '' }];
  for (const raw of Array.isArray(src.checkins) ? src.checkins : []) {
    const at = _num(raw && raw.timestamp);
    if (!(at > startMs) || at > nowMs) continue;
    boundaries.push({
      at,
      reason: 'checkin',
      place: _text(raw && (raw.name || raw.label || raw.wpId)),
    });
  }
  boundaries.sort((a, b) => a.at - b.at);
  // Two records on the same instant would be a zero-length lap; the later row
  // wins the boundary, which is the same "last writer states where we are"
  // rule the check-in store itself keeps.
  const windows = [];
  for (const b of boundaries) {
    if (windows.length && b.at === windows[windows.length - 1].at) {
      windows[windows.length - 1] = b;
      continue;
    }
    windows.push(b);
  }

  const intervals = _breakIntervals(src.breaks, nowMs);
  const open = intervals.filter((iv) => iv.end === 0).pop() || null;

  const laps = [];
  for (let i = 0; i < windows.length; i++) {
    const from = windows[i].at;
    const next = windows[i + 1];
    const to = next ? next.at : nowMs;
    laps.push({
      index: i + 1,
      reason: windows[i].reason,
      place: windows[i].place,
      startedAt: from,
      endedAt: next ? next.at : null,
      ms: _runningMs(from, to, intervals, nowMs),
    });
  }

  const kept = laps.length > TRIP_LAP_MAX ? laps.slice(-TRIP_LAP_MAX) : laps;
  return {
    ok: true,
    startedAt: startMs,
    nowMs,
    paused: !!open,
    pausedSince: open ? open.start : 0,
    // `lapMs` is the CURRENT lap only: it freezes while a break is open,
    // because the open break's minutes are subtracted from the window.
    lapMs: kept.length ? kept[kept.length - 1].ms : 0,
    totalMs: _runningMs(startMs, nowMs, intervals, nowMs),
    laps: kept,
  };
}

/** The lap clock for a draft, read through the check-in owner's own API. */
export function tripLapSnapshot(draft, opts) {
  const o = opts || {};
  const win = o.window || (typeof window !== 'undefined' ? window : null);
  const store = o.store || (win && win.localStorage) || null;
  const checkins = o.checkins || (win && win.WaypointCheckins) || null;
  const routeKey = (o.routeKey != null) ? String(o.routeKey) : tripLapRouteKey(draft);
  let rows = [];
  let breaks = [];
  try {
    if (checkins && typeof checkins.loadCheckins === 'function') {
      rows = checkins.loadCheckins(store, routeKey) || [];
    }
  } catch (_) { rows = []; }
  try {
    if (checkins && typeof checkins.loadBreaks === 'function') {
      breaks = checkins.loadBreaks(store, routeKey) || [];
    }
  } catch (_) { breaks = []; }
  const state = deriveLaps({
    startMs: (o.startMs != null) ? _num(o.startMs) : tripStartMs(draft),
    checkins: rows,
    breaks,
    nowMs: o.nowMs,
  });
  state.routeKey = routeKey;
  return state;
}

/**
 * Write the lap log into the trip record (`laps` gate section) so it can be
 * exported, archived and read on another device. Best-effort: a surface with
 * no gate module still shows the laps it derived.
 */
export function persistTripLaps(draft, opts) {
  const o = opts || {};
  const win = o.window || (typeof window !== 'undefined' ? window : null);
  if (!win) return null;
  const gate = win.TripGate;
  if (!gate || typeof gate.writeGateSection !== 'function') return null;
  const snapshot = o.snapshot || tripLapSnapshot(draft, o);
  if (!snapshot || !snapshot.ok || !snapshot.laps.length) return null;
  return gate.writeGateSection('laps', {
    laps: snapshot.laps.map((lap) => ({
      index: lap.index,
      reason: lap.reason,
      place: lap.place,
      startedAt: lap.startedAt,
      endedAt: lap.endedAt,
      ms: lap.ms,
    })),
  }, { persist: o.persist !== false });
}

const TripLapTimer = {
  TRIP_LAP_MAX,
  tripStartMs,
  tripLapRouteKey,
  deriveLaps,
  tripLapSnapshot,
  persistTripLaps,
};

if (typeof window !== 'undefined' && window) {
  window.TripLapTimer = TripLapTimer;
}

export default TripLapTimer;
