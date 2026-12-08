/**
 * local-path-store.mjs — keep downloaded OSM path geometry on the device.
 * ======================================================================
 *
 * The local-paths overlay holds its answers per view in memory, which is why a
 * join line could follow the mapped paths only until the page reloaded. This
 * stores those same answers so the NEXT session still has ways to route over —
 * without asking Overpass or the OSM API again.
 *
 * IndexedDB, not localStorage: one view's ways are easily a few hundred KB, and
 * localStorage would either refuse the write or block the main thread writing
 * it. The store is best-effort by design — private mode, a full quota or a
 * browser without IndexedDB simply means no persistence, and the app keeps
 * working from the live overlay.
 */

const DB_NAME = 'td_local_paths';
const DB_VERSION = 1;
const STORE = 'views';
/** Views kept on the device. Each is one fetched area; 25 covers a long trip. */
export const MAX_PATH_VIEWS = 25;
/** Older than this and it is not worth the space. */
export const MAX_PATH_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function _idb() {
  try {
    return (typeof indexedDB !== 'undefined' && indexedDB) ? indexedDB : null;
  } catch (_) { return null; }
}

function _open() {
  const factory = _idb();
  if (!factory) return Promise.resolve(null);
  return new Promise((resolve) => {
    let req;
    try { req = factory.open(DB_NAME, DB_VERSION); } catch (_) { resolve(null); return; }
    req.onupgradeneeded = function () {
      try {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      } catch (_) { /* a store we cannot create is a store we do not use */ }
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { resolve(null); };
    req.onblocked = function () { resolve(null); };
  });
}

/** The records to KEEP, newest first, past the count and age ceilings. Pure so
 *  the policy is testable without a database. */
export function prunePathViews(views, opts) {
  const o = opts || {};
  const max = Number.isFinite(o.max) ? o.max : MAX_PATH_VIEWS;
  const maxAge = Number.isFinite(o.maxAgeMs) ? o.maxAgeMs : MAX_PATH_AGE_MS;
  const now = Number.isFinite(o.now) ? o.now : Date.now();
  const list = Array.isArray(views) ? views.filter(Boolean) : [];
  const fresh = list.filter((v) => {
    const at = Number(v.at);
    return Number.isFinite(at) && (now - at) <= maxAge;
  });
  fresh.sort((a, b) => Number(b.at) - Number(a.at));
  return fresh.slice(0, Math.max(0, max));
}

/** Store one view's Overpass-shaped elements. Never rejects: persistence is a
 *  bonus, and a refused write must not fail the fetch that produced it. */
export async function savePathView(key, elements) {
  if (!key || !Array.isArray(elements) || !elements.length) return false;
  const db = await _open();
  if (!db) return false;
  try {
    const packed = { key: String(key), at: Date.now(), elements };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      tx.objectStore(STORE).put(packed);
    });
    await _prune(db);
    return true;
  } catch (_) {
    return false;
  } finally {
    try { db.close(); } catch (_) {}
  }
}

async function _prune(db) {
  try {
    const all = await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    const keep = prunePathViews(all);
    const keepKeys = new Set(keep.map((v) => v.key));
    const drop = all.filter((v) => v && !keepKeys.has(v.key));
    if (!drop.length) return;
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      const store = tx.objectStore(STORE);
      drop.forEach((v) => { try { store.delete(v.key); } catch (_) {} });
    });
  } catch (_) { /* pruning is housekeeping */ }
}

/** Every stored view, newest first. Never rejects; an unavailable store is an
 *  empty list, so callers can treat "no data" and "no database" the same. */
export async function loadPathViews() {
  const db = await _open();
  if (!db) return [];
  try {
    const all = await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    return prunePathViews(all);
  } catch (_) {
    return [];
  } finally {
    try { db.close(); } catch (_) {}
  }
}
