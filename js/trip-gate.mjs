/**
 * THE TRIP GATE — one document in the trip record that every surface reads.
 *
 * Today a trip's facts live in places only their owner can see: the meal picks in
 * the meal store (keyed by a bucket rule every reader has to re-derive), the
 * packing list in `td_gear_checklist`, the route in the designer's draft fields,
 * the timeline in its own widget. A reader in between — an export, an archive, a
 * second panel — can only guess, which is how the gear checklist's band ended up
 * with the trip's water and none of its food (report 2026-12-05).
 *
 * The gate is that shared place: `draft.tripGate` is a versioned document with
 * ONE owner per SECTION. The owner writes its section; every other surface reads
 * it. Nothing here is a cache — a section is the trip's own statement of itself,
 * which is what makes an export or an archived trip render the figures the trip
 * was actually planned with.
 *
 *   draft.tripGate = {
 *     v: 1,
 *     sections: {
 *       plan:     { owner: 'hydrationAndNutrition', updatedAt, meals: [...], hydration: [...] },
 *       gear:     { owner: 'gearPackCore', updatedAt, rows: [...], count },
 *       route:    { owner: 'tripDesigner', updatedAt, start, end, waypoints, distanceKm },
 *       timeline: { owner: 'tripTimeline', updatedAt, days: [...] },
 *       laps:     { owner: 'tripLapTimer', updatedAt, laps: [...] }
 *     }
 *   }
 *
 * Rules:
 *  - ONE writer per section, and it is the module that already OWNS that fact:
 *    the plan by the H&N card, the gear by GearPackCore's checklist writer, the
 *    route by the designer's save, the timeline by the itinerary schedule. A
 *    section is a STATEMENT of the trip (bounded, versioned, read-only to
 *    everyone else), not a second place to edit it — a surface that wants to
 *    change the gear still asks GearPackCore, which then republishes the section.
 *  - A section that states nothing is absent, and a reader falls back to its own
 *    derivation; no consumer is required to migrate in the same step.
 *  - Never fails the caller: a missing draft, a full quota or an offline RPC all
 *    leave the local draft as the answer instead of throwing.
 *  - Bounded on the way in (per-section normalizers cap counts and strings), so a
 *    malformed record cannot grow the draft without limit.
 */

export const TRIP_GATE_FIELD = 'tripGate';
export const TRIP_GATE_VERSION = 1;
export const TRIP_GATE_EVENT = 'td:trip-gate-changed';

/**
 * Every section the gate can carry, its owner, and whether that owner has
 * migrated yet. `owner` is the module that writes it; a section with
 * `migrated: false` is RESERVED (declared so readers and reviewers can see the
 * target state) and both reads and writes refuse it.
 */
export const TRIP_GATE_SECTIONS = Object.freeze({
  plan: Object.freeze({ owner: 'hydrationAndNutrition', migrated: true }),
  gear: Object.freeze({ owner: 'gearPackCore', migrated: true }),
  route: Object.freeze({ owner: 'tripDesigner', migrated: true }),
  timeline: Object.freeze({ owner: 'tripTimeline', migrated: true }),
  // The trip's LAP LOG (user request 2026-12-11: "elapsed time and laps (and
  // reason for resetting lap) is written as part of the trip … so we can export
  // it or store it and show it later"). Every lap states what started it — the
  // trip's start or a check-in — and how long it ran with the breaks removed, so
  // the record is the walk's own timing rather than a page-local stopwatch.
  laps: Object.freeze({ owner: 'tripLapTimer', migrated: true }),
});

export function isGateSection(name) {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(TRIP_GATE_SECTIONS, name);
}

export function isGateSectionMigrated(name) {
  const def = TRIP_GATE_SECTIONS[name];
  return !!(def && def.migrated);
}

// ── plan section ───────────────────────────────────────────────────────────
// The Hydration & Nutrition card's answer, resolved: the picks with their
// servings and grams, and the water/tabs/pet rows with the amounts being
// carried. A record, not a recipe — recomputing it would make an archived trip
// shift when a meal's grams or the forecast changed afterwards.
const MAX_PLAN_MEALS = 60;
const MAX_PLAN_HYDRATION = 12;
const MAX_TEXT = 160;
const MAX_GRAMS = 200000;

function _text(value) {
  return String(value == null ? '' : value).trim().slice(0, MAX_TEXT);
}

function _grams(value) {
  const n = Number(value);
  if (!isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_GRAMS, Math.round(n));
}

function _count(value) {
  const n = Number(value);
  if (!isFinite(n) || n <= 0) return 0;
  return Math.min(999, Math.round(n));
}

/** One meal row, or null when it states no usable name/weight. */
export function normalizePlanMealRow(row) {
  if (!row || typeof row !== 'object') return null;
  const name = _text(row.name);
  const grams = _grams(row.grams != null ? row.grams : row.weight);
  if (!name || !grams) return null;
  return {
    id: _text(row.id),
    name,
    servings: Math.max(1, _count(row.servings) || 1),
    grams,
    icon: _text(row.icon),
  };
}

/** One hydration/essentials row, or null when it states no usable name/weight. */
export function normalizePlanHydrationRow(row) {
  if (!row || typeof row !== 'object') return null;
  const name = _text(row.name);
  const grams = _grams(row.grams != null ? row.grams : (row.weight != null ? row.weight : row.wt));
  if (!name || !grams) return null;
  return {
    key: _text(row.key || row._hydKey),
    name,
    grams,
    amount: isFinite(Number(row.amount)) ? Number(row.amount) : null,
  };
}

function _normalizePlanSection(value, updatedAt) {
  if (!value || typeof value !== 'object') return null;
  const meals = [];
  const seenMeals = {};
  for (const raw of Array.isArray(value.meals) ? value.meals : []) {
    const row = normalizePlanMealRow(raw);
    if (!row || meals.length >= MAX_PLAN_MEALS) continue;
    const key = row.id || row.name.toLowerCase();
    if (seenMeals[key]) continue;
    seenMeals[key] = true;
    meals.push(row);
  }
  const hydration = [];
  const seenHyd = {};
  for (const raw of Array.isArray(value.hydration) ? value.hydration : []) {
    const row = normalizePlanHydrationRow(raw);
    if (!row || hydration.length >= MAX_PLAN_HYDRATION) continue;
    const key = row.key || row.name.toLowerCase();
    if (seenHyd[key]) continue;
    seenHyd[key] = true;
    hydration.push(row);
  }
  if (!meals.length && !hydration.length) return null;
  return {
    owner: TRIP_GATE_SECTIONS.plan.owner,
    updatedAt: _text(value.updatedAt) || _text(updatedAt) || new Date().toISOString(),
    meals,
    hydration,
  };
}

// ── gear section ───────────────────────────────────────────────────────────
// The packing list as the checklist states it. A SNAPSHOT, because the list is
// edited through GearPackCore and this section is how every other surface (an
// export, the archive, a second plugin) reads it without touching the store.
const MAX_GEAR_ROWS = 500;

function _normalizeGearSection(value, updatedAt) {
  if (!value || typeof value !== 'object') return null;
  const rows = [];
  for (const raw of Array.isArray(value.rows) ? value.rows : []) {
    if (rows.length >= MAX_GEAR_ROWS) break;
    if (!raw || typeof raw !== 'object') continue;
    const name = _text(raw.name);
    if (!name) continue;
    rows.push({
      name,
      weight: Math.max(0, Math.min(MAX_GRAMS, Math.round(Number(raw.weight) || 0))),
      category: _text(raw.category),
      sub: _text(raw.sub),
      packed: raw.packed === true,
      countsAs: _text(raw.countsAs),
    });
  }
  if (!rows.length) return null;
  return {
    owner: TRIP_GATE_SECTIONS.gear.owner,
    updatedAt: _text(value.updatedAt) || _text(updatedAt) || new Date().toISOString(),
    count: rows.length,
    rows,
  };
}

// ── route section ──────────────────────────────────────────────────────────
const MAX_WAYPOINTS = 200;

function _normalizePoint(raw) {
  if (!raw) return null;
  let lat = null;
  let lng = null;
  let name = '';
  if (typeof raw === 'string') {
    // A chain of NAMES is a real waypoint list (the designer stores
    // `waypointNames` beside the coordinates), so a name with no position is
    // still a stop on the trip.
    const text = _text(raw);
    return text ? { name: text, lat: null, lng: null } : null;
  }
  if (Array.isArray(raw)) {
    lat = Number(raw[0]);
    lng = Number(raw[1]);
  } else if (typeof raw === 'object') {
    lat = Number(raw.lat != null ? raw.lat : raw.latitude);
    lng = Number(raw.lng != null ? raw.lng : (raw.lon != null ? raw.lon : raw.longitude));
    name = _text(raw.name || raw.label || raw.title);
  }
  const okLat = isFinite(lat) && lat >= -90 && lat <= 90;
  const okLng = isFinite(lng) && lng >= -180 && lng <= 180;
  if (!okLat || !okLng) return name ? { name, lat: null, lng: null } : null;
  return { name, lat, lng };
}

function _normalizeRouteSection(value, updatedAt) {
  if (!value || typeof value !== 'object') return null;
  const waypoints = [];
  for (const raw of Array.isArray(value.waypoints) ? value.waypoints : []) {
    if (waypoints.length >= MAX_WAYPOINTS) break;
    const point = _normalizePoint(raw);
    if (point && (point.name || point.lat != null)) waypoints.push(point);
  }
  const start = _normalizePoint(value.start);
  const end = _normalizePoint(value.end);
  if (!waypoints.length && !start && !end) return null;
  const km = Number(value.distanceKm);
  return {
    owner: TRIP_GATE_SECTIONS.route.owner,
    updatedAt: _text(value.updatedAt) || _text(updatedAt) || new Date().toISOString(),
    start,
    end,
    waypoints,
    distanceKm: isFinite(km) && km >= 0 ? Math.min(100000, Math.round(km * 100) / 100) : null,
    shape: _text(value.shape),
  };
}

// ── timeline section ───────────────────────────────────────────────────────
const MAX_DAYS = 60;
const MAX_DAY_ITEMS = 40;

function _normalizeTimelineSection(value, updatedAt) {
  if (!value || typeof value !== 'object') return null;
  const days = [];
  for (const rawDay of Array.isArray(value.days) ? value.days : []) {
    if (days.length >= MAX_DAYS) break;
    if (!rawDay || typeof rawDay !== 'object') continue;
    const date = _text(rawDay.date);
    const items = [];
    for (const rawItem of Array.isArray(rawDay.items) ? rawDay.items : []) {
      if (items.length >= MAX_DAY_ITEMS) break;
      if (!rawItem || typeof rawItem !== 'object') continue;
      const title = _text(rawItem.title || rawItem.name || rawItem.label);
      if (!title) continue;
      items.push({ title, at: _text(rawItem.at || rawItem.time), kind: _text(rawItem.kind || rawItem.type) });
    }
    if (!date && !items.length) continue;
    days.push({ date, items });
  }
  if (!days.length) return null;
  return {
    owner: TRIP_GATE_SECTIONS.timeline.owner,
    updatedAt: _text(value.updatedAt) || _text(updatedAt) || new Date().toISOString(),
    days,
  };
}

// ── laps section ───────────────────────────────────────────────────────────
// The lap log the hero clock shows: one row per lap, with the reason it began
// (`start` or `checkin`), where it began, its window and the walking time inside
// it (breaks excluded, so a rest is never charged to a lap).
const MAX_LAPS = 200;
const MAX_LAP_MS = 12 * 60 * 60 * 1000;

function _normalizeLapsSection(value, updatedAt) {
  if (!value || typeof value !== 'object') return null;
  const laps = [];
  for (const raw of Array.isArray(value.laps) ? value.laps : []) {
    if (laps.length >= MAX_LAPS) break;
    if (!raw || typeof raw !== 'object') continue;
    const startedAt = Number(raw.startedAt);
    if (!isFinite(startedAt) || startedAt <= 0) continue;
    const endedRaw = Number(raw.endedAt);
    const reason = (raw.reason === 'start') ? 'start' : 'checkin';
    laps.push({
      index: laps.length + 1,
      reason,
      place: _text(raw.place),
      startedAt: Math.round(startedAt),
      endedAt: (isFinite(endedRaw) && endedRaw > startedAt) ? Math.round(endedRaw) : null,
      ms: Math.max(0, Math.min(MAX_LAP_MS, Math.round(Number(raw.ms) || 0))),
    });
  }
  if (!laps.length) return null;
  return {
    owner: TRIP_GATE_SECTIONS.laps.owner,
    updatedAt: _text(value.updatedAt) || _text(updatedAt) || new Date().toISOString(),
    laps,
  };
}

const SECTION_NORMALIZERS = {
  plan: _normalizePlanSection,
  gear: _normalizeGearSection,
  route: _normalizeRouteSection,
  timeline: _normalizeTimelineSection,
  laps: _normalizeLapsSection,
};

// ── reads ──────────────────────────────────────────────────────────────────

/**
 * The trip's gate document, or null when the trip has none yet.
 *
 * `sections: {}` is answered for a gate that exists but states nothing, so a
 * caller can tell "this trip predates the gate" (null) from "nothing in this
 * section" (a missing key) — the two have different fallbacks.
 */
export function readGate(draft) {
  if (!draft || typeof draft !== 'object') return null;
  const raw = draft[TRIP_GATE_FIELD];
  if (!raw || typeof raw !== 'object') return null;
  return { v: TRIP_GATE_VERSION, sections: (raw.sections && typeof raw.sections === 'object') ? raw.sections : {} };
}

/** One section, normalized; null when absent, reserved, or empty. */
export function readGateSection(draft, name) {
  if (!isGateSectionMigrated(name)) return null;
  const gate = readGate(draft);
  if (!gate) return null;
  const raw = gate.sections[name];
  const normalizer = SECTION_NORMALIZERS[name];
  return normalizer ? normalizer(raw) : (raw || null);
}

export function hasGateSection(draft, name) {
  return !!readGateSection(draft, name);
}

/**
 * Every section this trip states, normalized — the record an export or an
 * archived trip renders from. Only present sections appear, so a caller can
 * tell what the trip actually said.
 */
export function gateSnapshot(draft) {
  const out = {};
  for (const name of Object.keys(TRIP_GATE_SECTIONS)) {
    const section = readGateSection(draft, name);
    if (section) out[name] = section;
  }
  return out;
}

/** A copy of `draft` carrying the section (never mutates the argument). */
export function withGateSection(draft, name, value) {
  const base = (draft && typeof draft === 'object') ? draft : {};
  const gate = readGate(base) || { v: TRIP_GATE_VERSION, sections: {} };
  const sections = Object.assign({}, gate.sections);
  const normalizer = SECTION_NORMALIZERS[name];
  const normalized = normalizer ? normalizer(value) : null;
  if (normalized) sections[name] = normalized;
  else delete sections[name];
  const next = Object.assign({}, base);
  next[TRIP_GATE_FIELD] = { v: TRIP_GATE_VERSION, sections };
  return next;
}

/** The reader's live draft, however this surface spells it. */
function _liveDraft(win) {
  if (!win) return null;
  try {
    if (win.draftTripData && typeof win.draftTripData === 'object') return win.draftTripData;
  } catch (_) { /* no live draft */ }
  return null;
}

function _draftKey(win) {
  try {
    if (win && typeof win.tdDraftKey === 'function') return win.tdDraftKey();
  } catch (_) { /* fall through */ }
  return 'td_shell_designer_draft';
}

function _readStoredDraft(win) {
  try {
    const raw = win.localStorage ? win.localStorage.getItem(_draftKey(win)) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) { return null; }
}

function _dispatch(win, name, section) {
  try {
    if (!win || typeof win.dispatchEvent !== 'function' || typeof win.CustomEvent !== 'function') return;
    win.dispatchEvent(new win.CustomEvent(TRIP_GATE_EVENT, { detail: { section: name, value: section } }));
  } catch (_) { /* a listener is a nicety, not the contract */ }
}

let _pendingSave = false;
let _pendingDraft = null;

function _flushSave(win) {
  const draft = _pendingDraft;
  _pendingSave = false;
  _pendingDraft = null;
  if (!draft) return;
  try {
    if (win && win.API && typeof win.API.rpc === 'function') {
      win.API.rpc('saveTripDraft', 'active', draft).catch(() => {
        // OFFLINE IS NOT A FAILED SAVE. The local draft is already written, but a
        // server-only reader (another device, the export worker) would never see
        // this section if the rejection were swallowed — so the merged draft goes
        // into the durable outbox, which replays it through the same allowlisted
        // method on the next online transition (or from the service worker's
        // background sync). The key matches the designer's own trip save, so a
        // queued deploy and a queued plan collapse into one item (last writer
        // wins, and the server upserts by draftKey).
        try {
          if (win.OfflineOutbox && typeof win.OfflineOutbox.enqueue === 'function') {
            win.OfflineOutbox.enqueue('trip.save', ['active', draft], { idempotencyKey: 'trip.save::active' })
              .catch(() => { /* outbox storage is full — the local draft still stands */ });
          }
        } catch (_) { /* no outbox on this surface */ }
      });
    }
  } catch (_) { /* the local draft is the critical path */ }
}

function _saveServer(win, draft) {
  _pendingDraft = draft;
  if (_pendingSave) return;
  _pendingSave = true;
  const later = (fn) => {
    try { if (win && typeof win.setTimeout === 'function') { win.setTimeout(fn, 400); return; } } catch (_) { /* no timer */ }
    try { fn(); } catch (_) { /* best-effort */ }
  };
  later(() => _flushSave(win));
}

/**
 * Write one section — the section's OWNER only (the H&N panel wrote `plan`).
 *
 * Merges the section into the live draft AND the stored draft, republishes the
 * change, and asks the server to persist the merged draft (debounced, never
 * blocking). Returns the normalized section, or null when the section is
 * reserved, unknown, or states nothing.
 */
export function writeGateSection(name, value, opts) {
  if (!isGateSectionMigrated(name)) return null;
  const normalizer = SECTION_NORMALIZERS[name];
  if (!normalizer) return null;
  const o = opts || {};
  const win = o.window || (typeof window !== 'undefined' ? window : null);
  if (!win) return null;
  const normalized = normalizer(value, o.updatedAt);
  if (!normalized) return null;
  // The draft this write belongs to: the live one when the designer has it open,
  // otherwise the stored copy — read first, so a field this module does not own
  // is never dropped.
  const base = _liveDraft(win) || _readStoredDraft(win) || {};
  const next = withGateSection(base, name, normalized);
  const live = _liveDraft(win);
  try {
    if (live && next[TRIP_GATE_FIELD]) live[TRIP_GATE_FIELD] = next[TRIP_GATE_FIELD];
  } catch (_) { /* frozen draft — the stored copy below still lands */ }
  try {
    if (win.localStorage) win.localStorage.setItem(_draftKey(win), JSON.stringify(next));
  } catch (_) { /* quota — the server copy below still gets its chance */ }
  _dispatch(win, name, normalized);
  if (o.persist !== false) _saveServer(win, next);
  return normalized;
}

/** Test seam: drop the pending debounced server save. */
export function _resetGateSave() {
  _pendingSave = false;
  _pendingDraft = null;
}

const TripGate = {
  TRIP_GATE_FIELD,
  TRIP_GATE_VERSION,
  TRIP_GATE_EVENT,
  TRIP_GATE_SECTIONS,
  isGateSection,
  isGateSectionMigrated,
  normalizeGearSection: _normalizeGearSection,
  normalizeRouteSection: _normalizeRouteSection,
  normalizeTimelineSection: _normalizeTimelineSection,
  normalizeLapsSection: _normalizeLapsSection,
  gateSnapshot,
  normalizePlanMealRow,
  normalizePlanHydrationRow,
  readGate,
  readGateSection,
  hasGateSection,
  withGateSection,
  writeGateSection,
  _resetGateSave,
};

if (typeof window !== 'undefined' && window) {
  window.TripGate = TripGate;
}

export default TripGate;
