// js/saved-routes-sync.mjs — the saved-route LIBRARY crosses the account.
// =========================================================================
//
// `td_saved_routes` is still the one store every surface renders from: the
// panel, the widgets, the trip designer and the map all read it synchronously,
// and it works offline. What was missing is the account copy. A route drawn on
// a laptop did not exist on a phone, and nothing asked the server on boot.
//
// This module owns that binding:
//   • boot / foreground hydration through `appDataStore.registerDomain` — it
//     asks for the server list, merges it into the device store, and seeds the
//     server with routes the account does not have yet (first-device upgrade);
//   • write-through on the writers' own terms: the panel and the route actions
//     emit `saved-routes:save-requested` after they persist locally, and this
//     module uploads only routes whose signature changed;
//   • deletes become tombstones (`td_saved_routes_deleted`), retried on the
//     next hydration — without one, a delete made offline would be resurrected
//     by the very next server list.
//
// No window global: the registry is the only integration point, and the
// events are the only coupling to the classic/inlined writers.
//
// NOTE: `td_saved_routes_deleted` is device-side bookkeeping, not user data;
// it is cleared with the route store at account boundaries.

const ROUTE_KEY = 'td_saved_routes';
const TOMBSTONE_KEY = 'td_saved_routes_deleted';
const SYNC_DOMAIN_ID = 'saved-routes';
const REVISION_KEY = 'savedRoutes';
const MAX_TOMBSTONES = 500;

/** Route ids whose payload we have already sent this session. */
const _signatures = new Map();

function _win() {
  return typeof window !== 'undefined' ? window : null;
}

function _api() {
  const w = _win();
  return w && w.API && typeof w.API.rpc === 'function' ? w.API : null;
}

function readRoutes() {
  const w = _win();
  if (!w) return [];
  try {
    const raw = w.localStorage && w.localStorage.getItem(ROUTE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    if (w.TripDialedStorage && typeof w.TripDialedStorage.get === 'function') {
      const stored = w.TripDialedStorage.get(ROUTE_KEY, []);
      if (Array.isArray(stored)) return stored;
    }
  } catch (_) { /* malformed device copy — treat as empty, the server can reseed */ }
  return [];
}

function writeRoutes(routes) {
  const w = _win();
  const list = Array.isArray(routes) ? routes : [];
  try {
    if (w && w.localStorage) w.localStorage.setItem(ROUTE_KEY, JSON.stringify(list));
  } catch (_) { /* quota / private mode — the in-memory list still renders */ }
  try {
    if (w && w.TripDialedStorage && typeof w.TripDialedStorage.set === 'function') {
      w.TripDialedStorage.set(ROUTE_KEY, list);
    }
  } catch (_) { /* adapter mirror is best-effort */ }
  // Every widget (SavedRoutesWidget, the dashboard telemetry card, map
  // previews) listens on this channel; without it a hydrated list would only
  // appear after a remount.
  try {
    if (w && w.PluginEventBus && typeof w.PluginEventBus.emit === 'function') {
      w.PluginEventBus.emit('saved-routes', 'data:updated', { routes: list });
    }
  } catch (_) { /* a listener must not break persistence */ }
}

function readTombstones() {
  const w = _win();
  try {
    const raw = w && w.localStorage && w.localStorage.getItem(TOMBSTONE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id) : [];
  } catch (_) { return []; }
}

function writeTombstones(list) {
  const w = _win();
  try {
    if (!w || !w.localStorage) return;
    const bounded = (Array.isArray(list) ? list : []).slice(-MAX_TOMBSTONES);
    w.localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(bounded));
  } catch (_) { /* best-effort */ }
}

/** A stable list id for a record saved before ids were mandatory. */
function _derivedId(route) {
  const created = Number(route && route.createdAt) || 0;
  const name = String((route && route.name) || 'route').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'route';
  return 'sr-legacy-' + created + '-' + name;
}

function normalizeRoute(route) {
  if (!route || typeof route !== 'object' || Array.isArray(route)) return null;
  const id = route.id != null && String(route.id).trim()
    ? String(route.id).trim() : _derivedId(route);
  return Object.assign({}, route, { id });
}

function mergeRoutes(serverList, localList, tombstoned) {
  const localById = new Map();
  for (const local of localList) {
    if (!local) continue;
    localById.set(String(local.id), local);
  }
  const byId = new Map();
  for (const local of localList) {
    if (!local || tombstoned.has(String(local.id))) continue;
    byId.set(String(local.id), local);
  }
  for (const row of serverList) {
    const route = normalizeRoute(row);
    if (!route || tombstoned.has(String(route.id))) continue;
    // Server fields win; the local record contributes metadata the server does
    // not carry (offline-map cache hints, the transient UI bits).
    const local = localById.get(String(route.id));
    byId.set(String(route.id), Object.assign({}, local || {}, route));
  }
  return Array.from(byId.values()).sort(
    (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0),
  );
}

function _rememberSignatures(routes) {
  _signatures.clear();
  for (const route of routes) {
    if (!route || route.id == null) continue;
    _signatures.set(String(route.id), JSON.stringify(route));
  }
}

async function _retryTombstones(api) {
  const tombstones = readTombstones();
  if (!tombstones.length) return;
  const kept = [];
  for (const tombstone of tombstones) {
    try {
      await api.rpc('deleteSavedRoute', tombstone.id);
    } catch (_) {
      kept.push(tombstone);
    }
  }
  writeTombstones(kept);
}

/**
 * Pull the account's route library and merge it into the device store.
 * Registered as the `saved-routes` hydration domain.
 *
 * @returns {Promise<boolean>}
 */
async function hydrateSavedRoutes() {
  const api = _api();
  if (!api) return false;

  await _retryTombstones(api);

  let serverList;
  try {
    serverList = await api.rpc('listSavedRoutes');
  } catch (_) {
    return false; // offline / auth race: keep the device copy untouched
  }
  if (!Array.isArray(serverList)) return false;

  const tombstones = readTombstones();
  const tombstoned = new Set(tombstones.map((t) => String(t.id)));
  const local = readRoutes().map(normalizeRoute).filter(Boolean);
  const merged = mergeRoutes(serverList, local, tombstoned);
  writeRoutes(merged);

  // Seed the account with routes it does not have: the first signed-in device
  // after this feature lands has a library the server has never seen.
  const serverIds = new Set(serverList.map((r) => String(r && r.id)));
  for (const route of merged) {
    const id = String(route.id);
    if (serverIds.has(id) || tombstoned.has(id)) continue;
    try {
      await api.rpc('saveSavedRoute', route);
      serverIds.add(id);
    } catch (_) { /* retried on the next hydration */ }
  }

  _rememberSignatures(merged);
  return true;
}

/**
 * Upload routes the server does not have yet (or whose payload changed since
 * the last upload). Called from the writers' `saved-routes:save-requested`.
 */
function pushSavedRoutes(routes) {
  const api = _api();
  // A route whose delete is still OWED must never be uploaded: the writers'
  // `saved-routes:save-requested` also fires from surfaces that still hold a
  // pre-delete list (a bulk save re-emitting every route it can see), and
  // uploading one of those would recreate the account copy the tombstone exists
  // to keep deleted.
  const tombstoned = new Set(readTombstones().map((t) => String(t.id)));
  const list = (Array.isArray(routes) ? routes : []).map(normalizeRoute).filter(Boolean)
    .filter((route) => !tombstoned.has(String(route.id)));
  if (!api || !list.length) return Promise.resolve(false);
  let chain = Promise.resolve();
  for (const route of list) {
    const id = String(route.id);
    const signature = JSON.stringify(route);
    if (_signatures.get(id) === signature) continue;
    chain = chain.then(() => Promise.resolve(api.rpc('saveSavedRoute', route))
      .then(() => { _signatures.set(id, signature); }, () => { /* retried next save */ }));
  }
  return chain.then(() => true);
}

/**
 * Delete one route from both copies. The device copy is updated immediately;
 * the tombstone survives until the server confirms, so an offline delete is
 * not undone by the next list read.
 */
function deleteSavedRoute(id) {
  const wanted = String(id == null ? '' : id).trim();
  if (!wanted) return Promise.resolve(false);

  writeRoutes(readRoutes().filter((route) => String(route && route.id) !== wanted));
  _signatures.delete(wanted);

  const tombstones = readTombstones().filter((t) => String(t.id) !== wanted);
  tombstones.push({ id: wanted, at: Date.now() });
  writeTombstones(tombstones);

  const api = _api();
  if (!api) return Promise.resolve(false);
  return Promise.resolve(api.rpc('deleteSavedRoute', wanted))
    .then(() => {
      writeTombstones(readTombstones().filter((t) => String(t.id) !== wanted));
      return true;
    }, () => false);
}

function _onSaveRequested(event) {
  const routes = event && event.detail && event.detail.routes;
  if (Array.isArray(routes)) pushSavedRoutes(routes);
}

function _onDeleteRequested(event) {
  const id = event && event.detail && event.detail.id;
  if (id != null) deleteSavedRoute(id);
}

try {
  const w = _win();
  if (w && typeof w.addEventListener === 'function') {
    w.addEventListener('saved-routes:save-requested', _onSaveRequested);
    w.addEventListener('saved-routes:delete-requested', _onDeleteRequested);
  }
  if (w && w.appDataStore && typeof w.appDataStore.registerDomain === 'function') {
    w.appDataStore.registerDomain({
      id: SYNC_DOMAIN_ID,
      revisionKey: REVISION_KEY,
      hydrate: hydrateSavedRoutes,
    });
  }
} catch (_) { /* the device store still works without account sync */ }

export {
  ROUTE_KEY,
  TOMBSTONE_KEY,
  hydrateSavedRoutes,
  pushSavedRoutes,
  deleteSavedRoute,
  mergeRoutes,
  normalizeRoute,
};
