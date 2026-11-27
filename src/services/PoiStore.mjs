/**
 * src/services/PoiStore.mjs — the user's GLOBAL map POIs.
 *
 * A POI is a place the user curated on the map (camp, water, summit, food…).
 * It belongs to the ACCOUNT, not to a route: it is drawn on every route,
 * including a brand-new one, and discarding the route must never delete it.
 * The server owns the list (`poi_places`, RPC `listPois`/`addPoi`/`updatePoi`/
 * `deletePoi`); this module is the browser side of that store.
 *
 * Design (user decision: "cached reads + queued writes"):
 *   • reads are served from a local cache instantly, online or not, and
 *     refreshed from the server when it answers (`hydrate()`);
 *   • writes apply locally first and go into an OUTBOX that is replayed in
 *     order; a write that cannot reach the server stays queued (the server's
 *     add is an upsert by client id, so a replay can never duplicate a POI);
 *   • the cache records WHICH user it belongs to. A cache written by another
 *     account in the same browser is ignored rather than shown — otherwise a
 *     shared device would leak one account's POIs to the next.
 *
 * Pure ESM with injected seams (rpc / storage / connection / now / userId), so
 * the offline paths are unit-testable without a browser or a server.
 *
 *   import { createPoiStore } from '/js/services/PoiStore.mjs';
 */

/** Logical storage key (namespaced by TripDialedStorage). User-owned. */
export const POI_CACHE_KEY = 'td_poi_places';

/** Same ceiling the server enforces (server/rpc/pois.js). */
export const MAX_POIS = 500;

const RECORD_VERSION = 1;

/** Minimal shape check for a cached POI — a malformed entry is dropped, not rendered. */
function isPoi(value) {
  return !!value
    && typeof value === 'object'
    && typeof value.name === 'string' && value.name.length > 0
    && typeof value.lat === 'number' && Number.isFinite(value.lat)
    && typeof value.lon === 'number' && Number.isFinite(value.lon);
}

/** Turn arbitrary cached JSON into a usable record (never throws). */
function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const pois = Array.isArray(raw.pois) ? raw.pois.filter(isPoi) : [];
  const outbox = Array.isArray(raw.outbox)
    ? raw.outbox.filter((e) => e && typeof e === 'object' && typeof e.op === 'string')
    : [];
  const userId = typeof raw.userId === 'string' && raw.userId ? raw.userId : null;
  return { v: RECORD_VERSION, userId, pois, outbox };
}

function newId() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch (_) { /* fall through */ }
  return 'poi-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** Copy a POI through the known fields (the store never carries DB internals). */
function pickPoiFields(src) {
  const out = {
    name: String(src.name).trim(),
    lat: src.lat,
    lon: src.lon,
  };
  // `createdAt`/`updatedAt` are the server's own stamps, kept so a list can
  // offer "newest first" (SavedRoutesPanel's places pane does). They are read
  // only — never sent back or rendered as raw text.
  for (const key of ['id', 'pointType', 'customPointType', 'note', 'elev', 'createdAt', 'updatedAt']) {
    if (src[key] !== undefined && src[key] !== null && src[key] !== '') out[key] = src[key];
  }
  return out;
}

function applyPatch(poi, patch) {
  const next = { ...poi };
  for (const key of ['name', 'lat', 'lon', 'pointType', 'customPointType', 'note', 'elev']) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = patch[key];
  }
  return next;
}

export function createPoiStore({
  rpc,
  storage,
  connection = null,
  now = () => new Date(),
  userId = null,
  key = POI_CACHE_KEY,
} = {}) {
  if (typeof rpc !== 'function') throw new Error('createPoiStore requires rpc(method, ...args).');
  if (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function') {
    throw new Error('createPoiStore requires a storage adapter (get/set).');
  }

  let record = normalizeRecord(storage.get(key, null)) || { v: RECORD_VERSION, userId: null, pois: [], outbox: [] };
  let flushing = false;
  const subscribers = new Set();

  // A cache written by another account must never be shown (or read from). The
  // record is dropped from memory; the next hydrate()/write replaces it.
  if (userId && record.userId && record.userId !== userId) {
    record = { v: RECORD_VERSION, userId: null, pois: [], outbox: [] };
  }
  // First write of the session stamps the owner.
  if (userId && !record.userId) record.userId = userId;

  function persist() {
    try { storage.set(key, record); } catch (_) { /* quota / private mode — memory still serves */ }
  }

  function notify(source) {
    const snap = snapshot();
    subscribers.forEach((fn) => {
      try { fn(snap, source); } catch (_) { /* subscriber errors are isolated */ }
    });
    return snap;
  }

  function snapshot() {
    return {
      pois: record.pois.map((p) => ({ ...p })),
      pending: record.outbox.length,
    };
  }

  /** The server list wins for what the server knows; the outbox is re-applied on
   *  top so a POI added while offline is not erased by the refresh. */
  function mergeServerList(serverPois) {
    const merged = [];
    const seen = new Set();
    for (const poi of serverPois) {
      if (!isPoi(poi)) continue;
      const id = poi.id || newId();
      seen.add(id);
      merged.push({ ...pickPoiFields(poi), id });
    }
    for (const entry of record.outbox) {
      if (entry.op === 'add' && entry.poi && !seen.has(entry.poi.id)) {
        merged.push({ ...entry.poi });
        seen.add(entry.poi.id);
      } else if (entry.op === 'update') {
        const idx = merged.findIndex((p) => p.id === entry.id);
        if (idx !== -1) merged[idx] = applyPatch(merged[idx], entry.patch || {});
      } else if (entry.op === 'remove') {
        const idx = merged.findIndex((p) => p.id === entry.id);
        if (idx !== -1) merged.splice(idx, 1);
      }
    }
    // Local POIs the server has not answered about (and that are not queued)
    // are dropped: the server is authoritative for what exists.
    record.pois = merged;
  }

  async function hydrate() {
    const res = await rpc('listPois');
    const list = res && Array.isArray(res.pois) ? res.pois : [];
    mergeServerList(list);
    persist();
    return notify('hydrate');
  }

  /** Queue a write and try to push it. Never throws: an unreachable server
   *  leaves the entry queued, which is the whole point of the outbox. */
  function enqueue(entry) {
    record.outbox.push(entry);
    persist();
    notify(entry.op);
    return store.flush();
  }

  const store = {
    get userId() { return record.userId; },

    snapshot,

    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      subscribers.add(fn);
      return () => { subscribers.delete(fn); };
    },

    /** Refresh from the server, then replay anything the queue still holds. */
    async refresh() {
      try {
        await hydrate();
      } catch (err) {
        return { hydrated: false, pending: record.outbox.length, error: err };
      }
      const flushResult = await store.flush();
      return { hydrated: true, pending: flushResult.remaining, flushed: flushResult.flushed };
    },

    hydrate,

    /** Add a POI. Throws on invalid input, not on network failure. */
    add(fields) {
      const poi = pickPoiFields({ ...(fields || {}), lat: (fields || {}).lat, lon: (fields || {}).lon });
      if (!poi.name) throw new Error('A POI needs a name.');
      if (!Number.isFinite(poi.lat) || !Number.isFinite(poi.lon)) throw new Error('A POI needs finite coordinates.');
      if (record.pois.length >= MAX_POIS) throw new Error(`POI limit reached (${MAX_POIS}).`);
      poi.id = poi.id || newId();
      record.pois.push(poi);
      persist();
      notify('add');
      return enqueue({ op: 'add', poi: { ...poi } });
    },

    update(id, patch) {
      const idx = record.pois.findIndex((p) => p.id === id);
      if (idx === -1) return Promise.resolve({ ok: false, reason: 'not_found' });
      record.pois[idx] = applyPatch(record.pois[idx], patch || {});
      persist();
      notify('update');
      return enqueue({ op: 'update', id, patch: { ...(patch || {}) } });
    },

    remove(id) {
      const idx = record.pois.findIndex((p) => p.id === id);
      if (idx === -1) return Promise.resolve({ ok: false, reason: 'not_found' });
      const [removed] = record.pois.splice(idx, 1);
      persist();
      notify('remove');
      return enqueue({ op: 'remove', id, snapshot: removed });
    },

    /** Replay the outbox IN ORDER. Stops at the first failure so a later write
     *  can never overtake an earlier one; the rest stays queued. */
    async flush() {
      if (flushing) return { ok: true, flushed: 0, remaining: record.outbox.length };
      flushing = true;
      let flushed = 0;
      try {
        while (record.outbox.length) {
          const entry = record.outbox[0];
          try {
            if (entry.op === 'add') await rpc('addPoi', entry.poi);
            else if (entry.op === 'update') await rpc('updatePoi', entry.id, entry.patch);
            else if (entry.op === 'remove') await rpc('deletePoi', entry.id);
            else { record.outbox.shift(); continue; }
          } catch (err) {
            persist();
            return { ok: false, flushed, remaining: record.outbox.length, error: err };
          }
          record.outbox.shift();
          flushed++;
          persist();
        }
      } finally {
        flushing = false;
      }
      return { ok: true, flushed, remaining: 0 };
    },

    get pending() { return record.outbox.length; },

    /** Drop the cache when the account changes so nothing crosses users. */
    resetForUser(nextUserId) {
      const owner = nextUserId || null;
      if (record.userId === owner) return;
      record = { v: RECORD_VERSION, userId: owner, pois: [], outbox: [] };
      persist();
      notify('reset');
    },
  };

  // Nudge the queue whenever connectivity comes back. Best-effort: the store
  // works without a monitor (tests, desktop shell).
  if (connection && typeof connection.subscribe === 'function') {
    try {
      connection.subscribe((snap) => {
        if (snap && snap.online !== false && snap.status !== 'offline') store.flush();
      });
    } catch (_) { /* monitor absent — refresh()/flush() remain the manual path */ }
  }

  return store;
}

/**
 * Runtime seam: the shared instance the Map panel uses, wired to the app's
 * RPC bridge, versioned storage and connection monitor. Resolved lazily so the
 * service can be imported before those globals exist (tests, desktop shell).
 */
let singleton = null;

export function getPoiStore() {
  if (singleton) return singleton;
  const w = typeof window !== 'undefined' ? window : null;
  const rpc = (w && w.API && typeof w.API.rpc === 'function')
    ? (...args) => w.API.rpc(...args)
    : null;
  const storage = (w && w.TripDialedStorage) || null;
  if (!rpc || !storage) return null;
  const currentUser = w.__userIdentity && (w.__userIdentity.id || w.__userIdentity.userId);
  singleton = createPoiStore({
    rpc,
    storage,
    connection: w.ConnectionMonitor || null,
    userId: currentUser || null,
  });
  return singleton;
}

/** Test seam — reset the shared instance. */
export function __resetPoiStoreForTests() {
  singleton = null;
}
