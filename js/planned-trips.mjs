// js/planned-trips.mjs — the user's FUTURE trips: one store, one writer, one bridge.
// ====================================================================================
//
// A planned (future) trip is a trip the user intends to take: a name, an activity
// and a START DATE, plus the optional real trip fields the form offers (days,
// distance, elevation, place, notes). "Future" is not a flag — it is the date: the
// calendar classifies every trip by the days it covers, so a planned trip stops
// being upcoming on its own.
//
// ── Why this module exists ────────────────────────────────────────────────────
//
// The calendar could only ever show ONE upcoming trip, because the trips it reads
// are the ones that HAPPENED (the history-log caches) plus the single live designer
// draft. There was no store for "trips I am going to take", so a user planning two
// trips and a weekend outing had nowhere to put the second and third. This is that
// store, and it is a new DOMAIN rather than a new copy of an old one:
//
//   • `trip_drafts` is in-progress EDITING state, one active slot per user, and a
//     draft reset must not delete a trip the user still intends to take;
//   • the `trips` collection is the dashboard's write-only gear-payload dump
//     (`POST /api/trips` inserts the whole plan verbatim; nothing reads it back);
//   • `trip_logs` / the history caches are trips that HAPPENED.
//
// ── The rules this file holds ─────────────────────────────────────────────────
//
// **Server authoritative, local fallback** (AGENTS.md §9.4). The record lives on
// the server (`planned_trips`, see server/rpc/planned-trips.js) and on this device,
// because the calendar renders synchronously and must draw the trips while offline.
// `refresh()` takes the server's list; `list()` answers from the device copy.
//
// **A write is optimistic and never silently lost.** `save()`/`remove()` update the
// device copy and announce the change immediately, then persist. A persist that
// fails is QUEUED through `window.OfflineOutbox` (the same allowlisted replay path
// `trip.save` uses) rather than reported as saved-and-gone. The id is generated
// HERE, which is what makes that replay idempotent: the server upserts on
// (userId, id), so re-sending the same save updates one document.
//
// **A refresh must not delete a trip that has not reached the server yet.** The
// naive "server list replaces the local list" loses a trip created offline between
// the write and the flush. So `refresh()` keeps local records that are still
// UNCONFIRMED in this session or still PENDING in the outbox, and takes the server's
// answer for everything else.
//
// **The flat key belongs to this module alone.** `td_planned_trips` is written and
// read only here, through `TripDialedStorage` (the versioned namespace), and it is
// declared USER-OWNED in `js/trip-dialed-storage.mjs` + `src/auth/Login.html` so a
// sign-out wipes it: the next account must not inherit the previous user's trips.
//
// ── The bridge ────────────────────────────────────────────────────────────────
//
// `src/panels/CalendarPanel.mjs` is an INLINED include, and the build strips an
// inlined include's import lines (`npm run audit:inlined-imports`), so the panel
// reaches this module through the frozen `window.PlannedTrips` bridge at CALL time —
// the same pattern `js/custom-activity.mjs` and `js/trip-calendar.mjs` use. Without
// the bridge a consumer gets `null` and is expected to say so, never to write its
// own key: a missing capability must be visible.

/** The device copy. Versioned + namespaced by TripDialedStorage. */
const STORE_KEY = 'td_planned_trips';

/** Mirrors the server's list bound (`PLANNED_TRIP_LIMIT`). */
const MAX = 200;

/** Formats a stored date could arrive in. Only the date-only form is authored. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Optional numeric fields, with their real-world bounds (mirrors the schema). */
const NUMERIC_FIELDS = [
  { key: 'durationDays', min: 0, max: 365, positive: true },
  { key: 'distanceKm', min: 0, max: 100000, positive: false },
  { key: 'elevationGain', min: 0, max: 30000, positive: false },
];

/** Text fields, with their bounds. `activity`/`location` are optional, never null. */
const TEXT_FIELDS = [
  { key: 'activity', max: 60 },
  { key: 'location', max: 200 },
  { key: 'description', max: 2000 },
];

/** Fixed color palette for trip labels — drawn from the existing design-token
 *  family so no new colours are invented and colour is never the only meaning
 *  (§5.2). A trip record's `color` is one of these keys; the panel maps it to
 *  a CSS class that reads the canonical `--accent/--success/--warning/--critical`
 *  tokens plus two additional hues. */
const COLOR_PALETTE = ['accent', 'success', 'warning', 'critical', 'indigo', 'purple'];
function cleanColor(value) {
  if (value == null) return '';
  const c = String(value).trim();
  return COLOR_PALETTE.indexOf(c) !== -1 ? c : '';
}

/** Event type — a stable category the calendar uses for default emoji/color and
 *  intent. Stored as a key on the record; presentation is derived from it in
 *  UI. Older records have no type and normalize to `trip`. */
const TYPE_VALUES = ['trip', 'business', 'race', 'training'];
function cleanType(value) {
  if (value == null) return 'trip';
  const t = String(value).trim();
  return TYPE_VALUES.indexOf(t) !== -1 ? t : 'trip';
}

function parseIsoDateMs(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
  const p = value.split('-');
  const ms = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getTime();
  return isFinite(ms) ? ms : null;
}
function msToIsoDate(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}
function inclusiveDays(startMs, endMs) {
  return Math.round((endMs - startMs) / 86400000) + 1;
}

/** Reminder lead times offered on the future-trip form. Stored as a key on the
 *  planned-trip record; the panel shows it as a badge. Actual delivery (push,
 *  alarm, toast) is the shell's NotificationCenter business — this module only
 *  stores and surfaces the user's choice (§3.6: no ad-hoc notification types). */
const REMIND_LEAD_TIMES = ['dayBefore', 'morningOf'];
function cleanRemind(value) {
  if (value == null) return '';
  const r = String(value).trim();
  return REMIND_LEAD_TIMES.indexOf(r) !== -1 ? r : '';
}

/** Explicit trip status on a planned record. Overrides date classification:
 *  a cancelled trip never shows as upcoming even if its start date is ahead.
 *  History sources (past logs) never carry this field — they fall back to
 *  date classification — so `status` is additive, not a migration. */
const STATUS_VALUES = ['planned', 'inProgress', 'completed', 'cancelled', 'missed'];
function cleanStatus(value) {
  if (value == null) return '';
  const s = String(value).trim();
  return STATUS_VALUES.indexOf(s) !== -1 ? s : '';
}

function cleanOccurrenceLinks(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (let i = 0; i < raw.length && out.length < 400; i++) {
    const it = raw[i];
    if (!it || typeof it !== 'object') continue;
    const date = (typeof it.date === 'string' && ISO_DATE.test(it.date.trim())) ? it.date.trim()
      : (typeof it.occurrenceKey === 'string' && ISO_DATE.test(it.occurrenceKey.trim()) ? it.occurrenceKey.trim() : '');
    if (!date) continue;
    const row = { date };
    if (it.logId) row.logId = cleanText(it.logId, 120);
    if (it.archiveId) row.archiveId = cleanText(it.archiveId, 120);
    if (it.completedAt) row.completedAt = cleanText(it.completedAt, 40);
    if (it.status) row.status = cleanText(it.status, 40);
    out.push(row);
  }
  return out.length ? out : null;
}

/** A recurrence rule on a planned-trip record: how often it repeats and when
 *  it stops. Stored as a nested object (`{ freq, until?, count? }`) on the
 *  record; the panel expands occurrences at read time in a follow-up pass.
 *  Without expansion, a recurring trip paints once on its start date — the
 *  data model is in place, the expansion is the next lift. */
const RECURRENCE_FREQS = ['daily', 'everyOtherDay', 'weekly', 'monthly'];
function cleanRecurrence(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const freq = cleanRecurrenceFreq(raw.freq);
  if (!freq) return null;
  const out = { freq: freq };
  if (raw.until && ISO_DATE.test(String(raw.until))) out.until = String(raw.until);
  if (raw.count != null) {
    const n = Number(raw.count);
    if (isFinite(n) && n >= 1 && n <= 365) out.count = n;
  }
  return out;
}
function cleanRecurrenceFreq(value) {
  if (value == null) return '';
  const f = String(value).trim();
  return RECURRENCE_FREQS.indexOf(f) !== -1 ? f : '';
}

function storage() {
  if (typeof window === 'undefined') return null;
  return window.TripDialedStorage || null;
}

function bus() {
  if (typeof window === 'undefined') return null;
  return window.PluginEventBus || null;
}

/** Announce a change so every mounted surface repaints the SAME list. */
function emit(type, payload) {
  const b = bus();
  if (b && typeof b.emit === 'function') {
    try { b.emit('planned-trips', type, payload); } catch (_) { /* a listener must not break a save */ }
  }
}

function genId() {
  return 'pt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function cleanText(value, max) {
  if (value == null) return '';
  const s = String(value).trim();
  return s.length > max ? s.slice(0, max) : s;
}

function cleanNumber(value, field) {
  if (value === '' || value == null) return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!isFinite(n)) return null;
  if (field.positive ? n <= field.min : n < field.min) return null;
  if (n > field.max) return null;
  return n;
}

/**
 * The ONE normalizer. Both the writer and the reader come through here, so a
 * hand-edited or half-written record cannot reach the UI in a shape the writer
 * never produced — and an unusable record is DROPPED rather than rendered as a
 * blank row (`null`).
 *
 * @param {object} raw
 * @returns {object|null} a storable record, or null when it has no name/date
 */
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = cleanText(raw.name, 200);
  const startDate = cleanText(raw.startDate, 10);
  // A trip with no name is not a trip, and a trip with no readable start date
  // cannot be placed on a calendar (the event owner would refuse it anyway) — so
  // both are required here, at ONE boundary, rather than defended per reader.
  if (!name || !ISO_DATE.test(startDate)) return null;

  const record = {
    id: cleanText(raw.id, 120) || genId(),
    name: name,
    type: cleanType(raw.type),
    startDate: startDate,
  };
  const activity = cleanText(raw.activity, 60);
  const color = cleanColor(raw.color);
  const remind = cleanRemind(raw.remind);
  const status = cleanStatus(raw.status);
  const recurrence = cleanRecurrence(raw.recurrence);
  if (activity) record.activity = activity;
  if (color) record.color = color;
  if (remind) record.remind = remind;
  // Server schema currently accepts planned/inProgress/completed/cancelled.
  if (status && status !== 'missed') record.status = status;
  if (recurrence) record.recurrence = recurrence;

  const linkedLogId = cleanText(raw.linkedLogId, 120);
  const sourceLogId = cleanText(raw.sourceLogId, 120);
  const startedAt = cleanText(raw.startedAt, 40);
  const completedAt = cleanText(raw.completedAt, 40);
  const occurrenceLinks = cleanOccurrenceLinks(raw.occurrenceLinks || raw.completedOccurrences);
  if (linkedLogId) record.linkedLogId = linkedLogId;
  if (sourceLogId) record.sourceLogId = sourceLogId;
  if (startedAt) record.startedAt = startedAt;
  if (completedAt) record.completedAt = completedAt;
  if (occurrenceLinks) record.occurrenceLinks = occurrenceLinks;

  // End date is the calendar-first input; durationDays remains the canonical
  // span for existing consumers (TripCalendar, stats). Normalize both ways so
  // legacy records (startDate+durationDays) and new records (start/end) stay
  // compatible without data loss.
  const startMs = parseIsoDateMs(startDate);
  let endDate = '';
  let endMs = null;
  if (typeof raw.endDate === 'string' && ISO_DATE.test(raw.endDate)) {
    const ems = parseIsoDateMs(raw.endDate);
    if (ems != null && startMs != null && ems >= startMs) {
      endDate = raw.endDate;
      endMs = ems;
    }
  }

  let durationDays = cleanNumber(raw.durationDays, NUMERIC_FIELDS[0]);
  if (endMs != null && startMs != null) {
    const days = inclusiveDays(startMs, endMs);
    if (days >= 1 && days <= 365) durationDays = days;
  } else if (durationDays != null && startMs != null) {
    const span = Math.max(1, Math.ceil(durationDays));
    const derivedEnd = msToIsoDate(new Date(startMs).getFullYear() ? new Date(new Date(startMs).setDate(new Date(startMs).getDate() + span - 1)).getTime() : startMs);
    if (ISO_DATE.test(derivedEnd) && derivedEnd >= startDate) endDate = derivedEnd;
  }
  // Fallback: if endDate still missing but dates valid, mirror start date.
  if (!endDate && startMs != null) {
    if (durationDays != null) {
      const span = Math.max(1, Math.ceil(durationDays));
      const d = new Date(startMs);
      d.setDate(d.getDate() + span - 1);
      const de = msToIsoDate(d.getTime());
      if (ISO_DATE.test(de) && de >= startDate) endDate = de;
    } else {
      endDate = startDate;
    }
  }
  if (endDate) record.endDate = endDate;

  for (const field of NUMERIC_FIELDS) {
    if (field.key === 'durationDays') {
      if (durationDays !== null) record.durationDays = durationDays;
      continue;
    }
    const n = cleanNumber(raw[field.key], field);
    if (n !== null) record[field.key] = n;
  }
  for (const field of TEXT_FIELDS) {
    let source = raw[field.key];
    if (field.key === 'description' && (source == null || source === '')) source = raw.notes;
    const v = cleanText(source, field.max);
    if (v) record[field.key] = v;
  }
  return record;
}

/** Soonest first, then by name — the order the server's list read returns. */
function byStart(a, b) {
  if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1;
  return String(a.name).localeCompare(String(b.name));
}

function readAll() {
  // No window at all (a headless early boot, a Node suite) is "nothing stored",
  // never a crash: this reader is called from render paths.
  if (typeof window === 'undefined') return [];
  const store = storage();
  let raw = null;
  if (store && typeof store.get === 'function') {
    try { raw = store.get(STORE_KEY, null); } catch (_) { raw = null; }
  } else {
    // An early boot with no storage adapter yet still renders: localStorage is the
    // same binding the adapter wraps, so reading the namespaced key directly is
    // not a second store, only the same one before its helper is installed.
    try { raw = JSON.parse(window.localStorage.getItem('tripdialed.storage.v1.' + STORE_KEY) || 'null'); } catch (_) { raw = null; }
  }
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = {};
  for (const row of raw) {
    const rec = normalize(row);
    if (!rec || seen[rec.id]) continue;
    seen[rec.id] = true;
    out.push(rec);
  }
  out.sort(byStart);
  return out.slice(0, MAX);
}

function writeAll(records) {
  if (typeof window === 'undefined') return false;
  const store = storage();
  const value = records.slice(0, MAX);
  if (store && typeof store.set === 'function') {
    try { store.set(STORE_KEY, value, { migrate: true }); return true; } catch (_) { return false; }
  }
  try {
    window.localStorage.setItem('tripdialed.storage.v1.' + STORE_KEY, JSON.stringify(value));
    return true;
  } catch (_) { return false; }
}

/**
 * Ids written on this device that the server has not acknowledged yet. In memory
 * because it only needs to cover the window between an optimistic write and its
 * persist result; the outbox covers everything that outlives the tab.
 */
const unconfirmed = Object.create(null);

/** Ids still queued for replay, best-effort ('' when the outbox is absent). */
function pendingIds() {
  const outbox = (typeof window !== 'undefined' && window.OfflineOutbox) || null;
  if (!outbox || typeof outbox.pending !== 'function') return Promise.resolve(Object.create(null));
  return outbox.pending().then((items) => {
    const ids = Object.create(null);
    for (const item of (Array.isArray(items) ? items : [])) {
      if (!item || typeof item.idempotencyKey !== 'string') continue;
      const parts = item.idempotencyKey.split('::');
      if (parts.length === 2 && parts[1]) ids[parts[1]] = true;
    }
    return ids;
  }, () => Object.create(null));
}

/**
 * Queue a mutation for replay. The outbox is the DELIVERY record; a store that
 * swallowed this failure would tell the user their trip is saved when the server
 * has never heard of it.
 */
function enqueue(kind, payload, id) {
  const outbox = (typeof window !== 'undefined' && window.OfflineOutbox) || null;
  if (!outbox || typeof outbox.enqueue !== 'function') {
    emit('sync-failed', { id: id, kind: kind, reason: 'no-outbox' });
    return Promise.resolve(false);
  }
  return outbox.enqueue(kind, payload, { idempotencyKey: kind + '::' + id })
    .then(() => true, (err) => {
      emit('sync-failed', {
        id: id, kind: kind,
        reason: (err && err.message) ? err.message : 'outbox-full',
      });
      return false;
    });
}

function rpc(method) {
  const api = (typeof window !== 'undefined' && window.API) || null;
  if (!api || typeof api.rpc !== 'function') return null;
  try {
    return api.rpc.apply(api, Array.prototype.slice.call(arguments));
  } catch (_) {
    // API.rpc THROWS while offline instead of rejecting (js/api.service.mjs), so a
    // write cannot treat "offline" as anything but a failed persist.
    return Promise.reject(new Error('offline'));
  }
}

/** The user's planned trips, soonest first — synchronously, from the device copy. */
function list() {
  return readAll();
}

/** One planned trip by id, or null. */
function get(id) {
  const wanted = cleanText(id, 120);
  if (!wanted) return null;
  const rows = readAll();
  for (const row of rows) if (row.id === wanted) return row;
  return null;
}

/**
 * Pull the server's list and merge it into the device copy.
 *
 * Local records the server does not have are KEPT while they are unconfirmed
 * (written in this session) or pending (still queued in the outbox) — the
 * alternative discards a trip the user created offline a second before they came
 * back online. Everything else follows the server, which is what makes a delete on
 * another device actually take effect here.
 *
 * @returns {Promise<Array>} the list now stored on the device
 */
function refresh() {
  return pendingIds().then((pending) => {
    const call = rpc('listPlannedTrips');
    if (!call || typeof call.then !== 'function') return readAll();
    return call.then((serverList) => {
      const local = readAll();
      const rows = Array.isArray(serverList) ? serverList : [];
      const byId = Object.create(null);
      const merged = [];
      for (const row of rows) {
        const rec = normalize(row);
        if (!rec || byId[rec.id]) continue;
        // The server's own list is the ACKNOWLEDGEMENT: a record it now holds is
        // delivered, whether this tab queued it (the outbox replayed it) or a
        // flush in another tab did. Without this, a trip created offline would sit
        // "unconfirmed" for the rest of the session and a delete made elsewhere
        // could never take effect here.
        delete unconfirmed[rec.id];
        byId[rec.id] = true;
        merged.push(rec);
      }
      for (const rec of local) {
        if (byId[rec.id]) continue;
        if (!unconfirmed[rec.id] && !pending[rec.id]) continue;
        byId[rec.id] = true;
        merged.push(rec);
      }
      merged.sort(byStart);
      writeAll(merged);
      emit('changed', { records: merged, source: 'server' });
      return merged;
    }, () => readAll());
  });
}

/**
 * Write a planned trip. THE only writer of this fact in the app.
 *
 * Optimistic: the record lands on the device and every surface is told
 * immediately, then the server is asked to persist it. A persist that fails is
 * queued, never dropped.
 *
 * @param {object} input  { id?, name, activity?, startDate, durationDays?, … }
 * @returns {object|null} the stored record, or null when it is not a usable trip
 */
function save(input) {
  const record = normalize(input);
  if (!record) return null;
  const rows = readAll().filter((row) => row.id !== record.id);
  rows.push(record);
  rows.sort(byStart);
  writeAll(rows);
  unconfirmed[record.id] = true;
  emit('changed', { records: rows, source: 'local' });

  const call = rpc('savePlannedTrip', record);
  if (!call || typeof call.then !== 'function') {
    enqueue('planned.save', [record], record.id);
    return record;
  }
  call.then(() => {
    delete unconfirmed[record.id];
  }, () => {
    enqueue('planned.save', [record], record.id);
  });
  return record;
}

/**
 * Delete a planned trip by id. Idempotent: removing an id that is not stored is a
 * no-op rather than an error, which is what makes the replayed outbox item safe.
 *
 * @returns {boolean} whether a stored record was removed
 */
function remove(id) {
  const wanted = cleanText(id, 120);
  if (!wanted) return false;
  const rows = readAll();
  const kept = rows.filter((row) => row.id !== wanted);
  const removed = kept.length !== rows.length;
  delete unconfirmed[wanted];
  if (removed) writeAll(kept);
  emit('changed', { records: kept, source: 'local' });

  const call = rpc('deletePlannedTrip', wanted);
  if (!call || typeof call.then !== 'function') {
    enqueue('planned.delete', [wanted], wanted);
    return removed;
  }
  call.then(() => {}, () => {
    enqueue('planned.delete', [wanted], wanted);
  });
  return removed;
}

/**
 * Subscribe to this store's own change events. Returns an unsubscribe function.
 * Uses the shared event bus when it is installed, so a panel that mounted before
 * this module did still hears the first change.
 *
 * @param {function(string, object): void} fn
 * @returns {function(): void}
 */
function subscribe(fn) {
  const b = bus();
  if (!b || typeof b.on !== 'function' || typeof fn !== 'function') return function () {};
  // The bus is (pluginId, eventType, callback) and `on` returns its own
  // unsubscribe, so both channels are torn down together — a listener left
  // behind is how a panel repaints a surface that is already unmounted.
  const offs = [];
  for (const type of ['changed', 'sync-failed']) {
    const handler = (payload) => { fn(type, payload); };
    try {
      const off = b.on('planned-trips', type, handler);
      if (typeof off === 'function') offs.push(off);
    } catch (_) { /* an older bus without a return value — nothing to tear down */ }
  }
  return function () {
    for (const off of offs) { try { off(); } catch (_) { /* best-effort */ } }
  };
}

export function plannedTripsKey() { return STORE_KEY; }
export function listPlannedTrips() { return list(); }
export function getPlannedTrip(id) { return get(id); }
export function refreshPlannedTrips() { return refresh(); }
export function savePlannedTrip(input) { return save(input); }
export function removePlannedTrip(id) { return remove(id); }
export function normalizePlannedTrip(input) { return normalize(input); }
export function subscribePlannedTrips(fn) { return subscribe(fn); }

if (typeof window !== 'undefined') {
  window.PlannedTrips = Object.freeze({
    KEY: STORE_KEY,
    MAX: MAX,
    // The fixed colour vocabulary, published so an inlined include can offer
    // the SAME list the store validates `color` against. It has to cross this
    // bridge because the store is a module script: a bare `COLOR_PALETTE`
    // read from the panel resolves in a test sandbox (both files evaluated in
    // one scope) but is a ReferenceError in the browser, which killed the
    // future-trip form mount. A FROZEN COPY, not the store's own array: a
    // consumer must not be able to widen the vocabulary `cleanColor` accepts.
    palette: Object.freeze(COLOR_PALETTE.slice()),
    list: list,
    get: get,
    refresh: refresh,
    save: save,
    remove: remove,
    normalize: normalize,
    subscribe: subscribe,
  });
}

// Session revalidation (user report 2026-11): the future-trip list is
// server-owned, but only a CalendarPanel mount ever called refresh(), so after a
// reload the device copy could stay stale until the calendar was opened. The
// appDataStore registry runs this at boot and when the tab becomes visible /
// comes back online; `refresh()` keeps the unconfirmed + outbox merge rules in
// charge. Optional — the store works without the registry.
try {
  if (typeof window !== 'undefined' && window.appDataStore
      && typeof window.appDataStore.registerDomain === 'function') {
    window.appDataStore.registerDomain({ id: 'planned-trips', hydrate: refresh });
  }
} catch (_) { /* boot sync is progressive — the calendar still reads locally */ }
