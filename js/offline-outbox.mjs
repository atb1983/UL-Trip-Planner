/**
 * js/offline-outbox.mjs — durable offline write queue (offline-app proposal §4.3).
 * =================================================================================
 *
 * When the app is offline, mutations (v1: trip saves) are queued here and
 * replayed through the normal authenticated RPC allowlist the moment the
 * connection returns — "save locally, upload when you reconnect".
 *
 * Design:
 *   - Storage: IndexedDB (`tripdialed.outbox` / store `items`) for
 *     durability across tab close; falls back to the versioned localStorage
 *     store (`TripDialedStorage` key `td_outbox`) when IDB is unavailable
 *     (private mode / sandboxed contexts). Both are wiped by the existing
 *     `TripDialedStorage.resetOwned()` sign-out path via `clear()`.
 *   - Idempotency: every item carries a client-generated `idempotencyKey`.
 *     For `trip.save` it is `trip.save::active` — the server upserts the
 *     draft by `{ userId, draftKey }`, so replaying the same key can never
 *     duplicate; the newest enqueue REPLACES a pending item with the same
 *     key (last-writer-wins, v1).
 *   - Replay: `flush()` replays pending items sequentially through
 *     `window.API.rpc` (the allowlisted registry — no new endpoints). It
 *     self-wires to ConnectionMonitor: flushes on any `online` transition
 *     and once shortly after boot. Emits `PluginEventBus` ('offline-outbox',
 *     'flushed', { replayed, failed }) so surfaces can flip pending pills.
 *   - Cleanup: `clear()` drops every queued item — called from the sign-out
 *     path (user data never survives logout).
 *
 * NO `import` statements — GAS include-pipeline gotcha. Exposed as
 * `window.OfflineOutbox` (recorded in the window-namespace baseline).
 */

(function () {
  'use strict';

  // ── Kind registry ───────────────────────────────────────────────────
  // `kind` → the allowlisted RPC method used on replay. The payload is the
  // RPC args array. Add a kind + a replay method to extend the outbox.
  // v2: `mission.save` — the mission lock/unlock state (deploy → finish
  // transition) queued the same way a trip save is, so deploying offline
  // survives to reconnect. The server upserts mission state per user, so
  // replay of the LAST-writer state is idempotent and correct (a lock
  // followed by an unlock collapses to unlock; LWW by key).
  //
  // v3: the `crew.*` family (audit D19 / PR-SEP-12) — the crew roster writes
  // that used to be announced as saved whether or not the server had them.
  // All three are idempotent BY ID: `saveCrewMember` upserts on memberId,
  // `deleteCrewMember` removes that id, and `reorderCrewMembers` replaces the
  // whole order, so replaying an item can never duplicate a member. That is
  // the property that makes them safe to queue at all — and the reason the
  // payload is the RPC args array, unchanged.
  var KIND_METHODS = {
    'trip.save': 'saveTripDraft',
    'mission.save': 'saveMissionState',
    'crew.save': 'saveCrewMember',
    'crew.delete': 'deleteCrewMember',
    'crew.reorder': 'reorderCrewMembers',
    // v4: the planned (future) trip list — the calendar's future-trip form. Both
    // are idempotent BY ID: `savePlannedTrip` upserts on the client-generated id
    // (so a replayed save updates one document instead of adding a second trip)
    // and `deletePlannedTrip` removes that id (so a replayed delete is a no-op).
    // That is the property that makes them safe to queue at all. The payload is
    // the RPC args array, unchanged, and `js/planned-trips.mjs` is the single
    // enqueuer — the id in the idempotency key is the record's own id.
    'planned.save': 'savePlannedTrip',
    'planned.delete': 'deletePlannedTrip',
    // v5: the archived trip record. `saveTripLog` upserts on the client's
    // archiveId, so a replayed archive updates the row the trip already owns
    // instead of adding a second copy of the trip to the history. Queued when
    // the finish happens offline — without this the trip would exist only in
    // the localStorage mirror, which sign-out wipes.
    'trip.archive': 'saveTripLog'
  };

  // ── Storage identifiers ──────────────────────────────────────────────
  var IDB_NAME = 'tripdialed.outbox';
  var IDB_STORE = 'items';
  var IDB_VERSION = 1;
  var LS_KEY = 'td_outbox'; // via TripDialedStorage (namespaced + versioned)

  // ── Retry budget ─────────────────────────────────────────────────────
  // A replay that fails is retried, but a replay that CANNOT succeed must not
  // be retried forever: every online transition and every cold boot used to
  // replay a permanently-invalid item, register another Background Sync, and
  // count another attempt — burning battery and data and, worse, filling the
  // queue with items that will never drain. Bounded retries with a growing gap
  // (`nextAttemptAt`) and a terminal `blocked` status keep the user's work
  // visible without pretending it is still in flight; `retryBlocked()` is the
  // person's way back in.
  var MAX_ATTEMPTS = 8;
  // Offsets are the gap AFTER the Nth failed attempt. The last entry is reused,
  // so a flaky link settles at one try an hour instead of one per event.
  var BACKOFF_MS = [0, 5000, 15000, 60000, 180000, 600000, 1800000, 3600000];

  function _now() { return Date.now(); }

  /** An error that a retry cannot fix (the server refused the payload). */
  function _isPermanentError(err) {
    if (!err) return false;
    var status = Number(err.status || err.statusCode || 0);
    if (status === 400 || status === 422) return true;
    var code = String(err.code || '');
    return code === 'VALIDATION_ERROR' || code === 'SCHEMA_ERROR' || code === 'BAD_REQUEST';
  }

  /** An error a SIGNED-OUT replay hits — the person can fix it, a timer cannot. */
  function _isAuthError(err) {
    var status = Number((err && (err.status || err.statusCode)) || 0);
    return status === 401 || status === 403;
  }

  function _emit(eventType, data) {
    try {
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.emit === 'function') {
        window.PluginEventBus.emit('offline-outbox', eventType, data);
      }
    } catch (_) { /* a listener is a nicety, not the contract */ }
  }

  var _idb = null;          // cached IDBDatabase
  var _idbFailed = false;   // IDB unavailable → stick to localStorage
  var _flushPromise = null;
  var _wired = false;

  function _genId() {
    return 'ob-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  // ── IndexedDB adapter ────────────────────────────────────────────────
  function _openDb() {
    if (_idb) return Promise.resolve(_idb);
    if (_idbFailed) return Promise.reject(new Error('IDB unavailable'));
    return new Promise(function (resolve, reject) {
      var req;
      try {
        req = indexedDB.open(IDB_NAME, IDB_VERSION);
      } catch (err) { _idbFailed = true; reject(err); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function () {
        _idb = req.result;
        resolve(_idb);
      };
      req.onerror = function () { _idbFailed = true; reject(req.error); };
    });
  }

  function _idbTx(mode, fn) {
    return _openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, mode);
        var store = tx.objectStore(IDB_STORE);
        var out;
        try { out = fn(store); } catch (err) { reject(err); return; }
        tx.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('IDB tx aborted')); };
      });
    });
  }

  function _idbGetAll() {
    return _idbTx('readonly', function (store) { return store.getAll(); });
  }
  function _idbPut(item) {
    return _idbTx('readwrite', function (store) { store.put(item); });
  }
  function _idbDelete(id) {
    return _idbTx('readwrite', function (store) { store.delete(id); });
  }
  function _idbClear() {
    return _idbTx('readwrite', function (store) { store.clear(); });
  }

  // ── localStorage adapter (versioned store fallback) ──────────────────
  function _lsGetAll() {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage &&
          typeof window.TripDialedStorage.get === 'function') {
        var v = window.TripDialedStorage.get(LS_KEY, []);
        return Array.isArray(v) ? v : [];
      }
      var raw = window.localStorage.getItem(LS_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
  }
  // Returns true on success, false when the write failed (quota / private
  // mode). The outbox uses this to surface a quota toast instead of
  // silently dropping the user's queued mutation (offline-app §9.6).
  function _lsSave(items) {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage &&
          typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(LS_KEY, items);
        return true;
      }
      window.localStorage.setItem(LS_KEY, JSON.stringify(items));
      return true;
    } catch (_) { return false; }
  }
  function _lsPut(item) {
    var items = _lsGetAll();
    var i = items.findIndex(function (it) { return it.id === item.id; });
    if (i === -1) items.push(item); else items[i] = item;
    return _lsSave(items);
  }
  function _lsDelete(id) {
    _lsSave(_lsGetAll().filter(function (it) { return it.id !== id; }));
  }
  function _lsClear() {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage &&
          typeof window.TripDialedStorage.remove === 'function') {
        window.TripDialedStorage.remove(LS_KEY);
        return;
      }
      window.localStorage.removeItem(LS_KEY);
    } catch (_) { /* best-effort */ }
  }

  // ── Adapter dispatch (IDB primary, localStorage fallback) ────────────
  // Switching to the fallback must not make what IDB already holds
  // invisible: pending() would stop reporting items that were queued before
  // the failure and flush() would never replay them, so one quota/IDB error
  // silently lost the user's queued work. Read IDB one last time, merge those
  // items into the fallback list, then switch.
  function _migrateIdbToLocal() {
    return _idbGetAll().catch(function () { return []; }).then(function (items) {
      _idbFailed = true;
      var merged = _lsGetAll();
      (items || []).forEach(function (it) {
        if (!it || !it.id) return;
        var at = -1;
        for (var i = 0; i < merged.length; i++) {
          if (merged[i] && merged[i].id === it.id) { at = i; break; }
        }
        if (at === -1) merged.push(it); else merged[at] = it;
      });
      merged.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      if (!_lsSave(merged)) throw new Error('Outbox storage full');
    });
  }
  function _getAll() {
    if (typeof indexedDB !== 'undefined' && !_idbFailed) {
      return _idbGetAll().catch(function () {
        return _migrateIdbToLocal().then(_lsGetAll, _lsGetAll);
      });
    }
    return Promise.resolve(_lsGetAll());
  }
  function _put(item) {
    if (typeof indexedDB !== 'undefined' && !_idbFailed) {
      return _idbPut(item).catch(function (err) {
        return _migrateIdbToLocal().then(function () {
          if (!_lsPut(item)) return Promise.reject(err);
          return undefined;
        }, function () { return Promise.reject(err); });
      });
    }
    if (!_lsPut(item)) return Promise.reject(new Error('Outbox storage full'));
    return Promise.resolve();
  }
  function _delete(id) {
    if (typeof indexedDB !== 'undefined' && !_idbFailed) {
      return _idbDelete(id).catch(function () { _idbFailed = true; _lsDelete(id); });
    }
    _lsDelete(id);
    return Promise.resolve();
  }
  function _clear() {
    if (typeof indexedDB !== 'undefined' && !_idbFailed) {
      return _idbClear().catch(function () { _idbFailed = true; _lsClear(); });
    }
    _lsClear();
    return Promise.resolve();
  }

  // ── Metered-connection guard (open question 4) ───────────────────────
  // Cheap "is this a metered/capped link?" check via the Network
  // Information API (effectiveType slow-2g/2g or saveData). Used to warn
  // when a queued flush will consume user data. Not a hard block — replay
  // still proceeds (stranding user work is worse); the warning lets
  // surfaces say "uploading on cellular".
  function _isMetered() {
    try {
      if (typeof navigator === 'undefined' || !navigator.connection) return false;
      if (navigator.connection.saveData === true) return true;
      var et = navigator.connection.effectiveType || '';
      return et === 'slow-2g' || et === '2g';
    } catch (_) { return false; }
  }

  // ── Public API ───────────────────────────────────────────────────────
  var OfflineOutbox = {

    /** @returns {string[]} supported mutation kinds. */
    kinds: function () { return Object.keys(KIND_METHODS); },

    /**
     * Queue a mutation for later replay. Replacing a pending item with the
     * same (kind, idempotencyKey) — last-writer-wins, so repeated saves of
     * the same draft collapse into one queued item.
     * @param {string} kind - e.g. 'trip.save'
     * @param {Array} payload - RPC args array replayed on flush
     * @param {Object} [opts] - { idempotencyKey }
     * @returns {Promise<Object>} the queued item
     */
    enqueue: function (kind, payload, opts) {
      if (!KIND_METHODS.hasOwnProperty(kind)) {
        return Promise.reject(new Error('Unknown outbox kind: ' + kind));
      }
      var idem = (opts && opts.idempotencyKey) ? String(opts.idempotencyKey) : (kind + '::' + Date.now());
      return _getAll().then(function (items) {
        var existing = null;
        for (var i = 0; i < items.length; i++) {
          // A BLOCKED item is still this key's item: the user's newer payload
          // replaces it (and gets a fresh retry budget) instead of joining it
          // with a second copy of the same write.
          if (items[i].kind === kind && items[i].idempotencyKey === idem
              && (items[i].status === 'pending' || items[i].status === 'blocked')) {
            existing = items[i];
            break;
          }
        }
        var item = {
          id: existing ? existing.id : _genId(),
          kind: kind,
          payload: payload,
          idempotencyKey: idem,
          createdAt: existing ? existing.createdAt : Date.now(),
          // A NEW payload deserves a NEW budget: the previous attempts belonged
          // to a version of this write the user has since replaced.
          attempts: 0,
          nextAttemptAt: 0,
          blockedReason: null,
          status: 'pending',
          error: null
        };
        return _put(item).then(function () {
          _requestSync(); // ask the SW to wake us when connectivity returns
          return item;
        }, function (err) {
          // Quota / storage failure — never drop the user's mutation
          // silently: emit a quota-error event so surfaces can toast a
          // clear "not enough storage" message (offline-app §9.6).
          try {
            if (typeof window !== 'undefined' && window.PluginEventBus &&
                typeof window.PluginEventBus.emit === 'function') {
              window.PluginEventBus.emit('offline-outbox', 'quota-error', {
                kind: kind,
                message: (err && err.message) ? err.message : 'Outbox storage full',
              });
            }
          } catch (_) { /* best-effort */ }
          return Promise.reject(err);
        });
      });
    },

    /** @returns {Promise<Array>} pending items (oldest first). */
    pending: function () {
      return _getAll().then(function (items) {
        return items
          .filter(function (it) { return it.status === 'pending'; })
          .sort(function (a, b) { return a.createdAt - b.createdAt; });
      });
    },

    /** Remove a completed item. @returns {Promise} */
    markDone: function (id) { return _delete(id); },

    /**
     * Record a failed replay. The item stays `pending` (and visible) with a
     * growing gap before its next try; once the budget is spent — or the server
     * has refused the payload outright — it becomes `blocked`, which is kept
     * but never replayed again without `retryBlocked()`.
     *
     * @param {string} id
     * @param {Error} error
     * @param {number} [now] - timestamp override (tests)
     * @returns {Promise} resolves with the stored item (or undefined)
     */
    markFailed: function (id, error, now) {
      return _getAll().then(function (items) {
        var it = null;
        for (var i = 0; i < items.length; i++) {
          if (items[i].id === id) { it = items[i]; break; }
        }
        if (!it) return undefined;
        it.attempts = (it.attempts || 0) + 1;
        it.error = error && error.message ? error.message : String(error);
        var permanent = _isPermanentError(error);
        var exhausted = it.attempts >= MAX_ATTEMPTS;
        if (permanent || exhausted) {
          it.status = 'blocked';
          it.blockedReason = permanent ? 'refused' : (_isAuthError(error) ? 'auth' : 'exhausted');
          it.nextAttemptAt = 0;
          _emit('blocked', {
            id: it.id,
            kind: it.kind,
            idempotencyKey: it.idempotencyKey,
            reason: it.blockedReason,
            attempts: it.attempts,
            error: it.error
          });
        } else {
          var gap = BACKOFF_MS[Math.min(it.attempts, BACKOFF_MS.length - 1)] || 0;
          it.nextAttemptAt = (typeof now === 'number' ? now : _now()) + gap;
        }
        return _put(it).then(function () { return it; });
      });
    },

    /** @returns {Promise<Array>} items that stopped retrying, awaiting a person. */
    blocked: function () {
      return _getAll().then(function (items) {
        return items
          .filter(function (it) { return it.status === 'blocked'; })
          .sort(function (a, b) { return a.createdAt - b.createdAt; });
      });
    },

    /**
     * Put blocked items back in the queue with a fresh budget. Called by a
     * surface's "retry" action, and after a replay succeeds (the link and the
     * session are evidently healthy again) — never automatically for an item
     * the server REFUSED, because that payload will be refused again.
     *
     * @param {Object} [opts] - { includeRefused: boolean, now: number }
     * @returns {Promise<number>} how many items were reopened
     */
    retryBlocked: function (opts) {
      var o = opts || {};
      return _getAll().then(function (items) {
        var reopened = 0;
        var writes = [];
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          if (!it || it.status !== 'blocked') continue;
          if (it.blockedReason === 'refused' && !o.includeRefused) continue;
          // `reasons` narrows the reopen to one cause (boot re-arms AUTH blocks
          // only — a refusal would be refused again, and re-arming an exhausted
          // item on every launch would spend eight attempts per boot).
          if (o.reasons && o.reasons.indexOf(it.blockedReason) === -1) continue;
          it.status = 'pending';
          it.attempts = 0;
          it.nextAttemptAt = 0;
          it.blockedReason = null;
          writes.push(_put(it));
          reopened++;
        }
        return Promise.all(writes).then(function () { return reopened; });
      });
    },

    /**
     * Replay all pending items sequentially through window.API.rpc using
     * the allowlisted method for each kind. Resolves with
     * { replayed, failed } — failed items stay pending (retry on the next
     * online transition). Emits ('offline-outbox', 'flushed') on completion.
     * @returns {Promise<{replayed:number, failed:number}>}
     */
    flush: function () {
      if (_flushPromise) return _flushPromise;
      // Gate: offline support disabled — skip flush, items stay queued.
      if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
        return Promise.resolve({ replayed: 0, failed: 0 });
      }
      // A FLUSH WITH NO LINK IS NOT A RETRY. The boot call already refused to
      // flush while the monitor said offline, but every OTHER caller could not:
      // the SW's Background Sync relay, a surface's "sync now", or an `online`
      // transition that fires before the monitor re-measures. Each of those spent
      // one of an item's eight attempts on a call that could only fail, so a
      // queued trip save could reach its budget without ever meeting a server.
      // Nothing is examined here, so the result says so instead of pretending a
      // deferral was a replay.
      try {
        if (typeof window !== 'undefined' && window.ConnectionMonitor &&
            typeof window.ConnectionMonitor.getSnapshot === 'function') {
          var linkSnap = window.ConnectionMonitor.getSnapshot();
          if (linkSnap && linkSnap.status === 'offline') {
            return Promise.resolve({ replayed: 0, failed: 0, offline: true });
          }
        }
      } catch (_) { /* no monitor — flush as before */ }
      if (typeof window === 'undefined' || typeof window.API === 'undefined' ||
          typeof window.API.rpc !== 'function') {
        return Promise.resolve({ replayed: 0, failed: 0 });
      }
      _flushPromise = this.pending().then(function (all) {
        // A BACKOFF IS NOT A FAILURE: an item waiting out its gap is skipped
        // silently, so one flaky write cannot hold the queue (or re-count an
        // attempt on every boot) while a newer write sits behind it.
        var at = _now();
        var items = all.filter(function (it) { return !it.nextAttemptAt || it.nextAttemptAt <= at; });
        var deferred = all.length - items.length;
        var replayed = 0;
        var failed = 0;
        function next(i) {
          if (i >= items.length) return Promise.resolve();
          var item = items[i];
          var method = KIND_METHODS[item.kind];
          return window.API.rpc.apply(window.API, [method].concat(item.payload))
            .then(function () {
              replayed++;
              // Trip-save replays mutate the server draft → the scoped
              // cached copy (getTripDraft) is stale; invalidate it so the
              // next offline read sees fresh data (offline-app §4.2).
              if (item.kind === 'trip.save' && typeof window !== 'undefined'
                  && window.AppCache && typeof window.AppCache.invalidateMethod === 'function') {
                try { window.AppCache.invalidateMethod('getTripDraft'); } catch (_) { /* best-effort */ }
              }
              return OfflineOutbox.markDone(item.id);
            })
            .catch(function (err) {
              failed++;
              return OfflineOutbox.markFailed(item.id, err).then(function (stored) {
                // A BLOCKED item is not a retry: asking the browser to wake the
                // tab for it is a wake-up that can never succeed.
                if (!stored || stored.status !== 'blocked') {
                  _requestSync(); // retry via Background Sync even with the tab closed
                }
                return stored;
              });
            })
            .then(function () { return next(i + 1); });
        }
        return next(0).then(function () {
          return { replayed: replayed, failed: failed, deferred: deferred };
        });
      }).then(function (result) {
        _flushPromise = null;
        try {
          if (typeof window !== 'undefined' && window.PluginEventBus &&
              typeof window.PluginEventBus.emit === 'function') {
            window.PluginEventBus.emit('offline-outbox', 'flushed', result);
            // Metered warning (open question 4): emit a second event when a
            // flush actually replayed on a metered/capped link so surfaces
            // can warn about data use without blocking the replay.
            if (result.replayed > 0 && _isMetered()) {
              window.PluginEventBus.emit('offline-outbox', 'metered-flush', {
                replayed: result.replayed,
                metered: true
              });
            }
          }
        } catch (_) { /* best-effort */ }
        // THE LINK WORKS AGAIN: an item blocked by a network or session gap is
        // worth one more try. A payload the server REFUSED is not reopened — it
        // would be refused again, and that is what `blockedReason` records.
        if (result.replayed > 0 && result.failed === 0) {
          try {
            OfflineOutbox.retryBlocked().then(function (reopened) {
              if (reopened > 0) _requestSync();
            }, function () { /* stays blocked */ });
          } catch (_) { /* best-effort */ }
        }
        return result;
      }, function (err) {
        _flushPromise = null;
        throw err;
      });
      return _flushPromise;
    },

    /**
     * Drop every queued item. Called from the sign-out path — user-owned
     * queued data must never survive logout (offline-app §4.1 cleanup).
     * @returns {Promise}
     */
    clear: function () { return _clear(); },

    /** @returns {boolean} whether the current link looks metered/capped. */
    isMetered: function () { return _isMetered(); }
  };

  // ── Replay wiring (self-wired at module load) ────────────────────────
  // Flush on any ConnectionMonitor `online` transition (covers reconnect +
  // the dev offline simulator being turned off) and once shortly after boot
  // when pending items survived a reload. Also: SW Background Sync relay
  // (offline-app §9.5) — the worker posts a 'td-outbox-flush' message when
  // its sync tag fires (tab closed + connectivity back); we listen and
  // flush. Sync is registered from enqueue() so a queued item always
  // requests a wake-up, and again after a failed flush.
  function _wire() {
    if (_wired) return;
    _wired = true;
    try {
      if (typeof window !== 'undefined' && window.ConnectionMonitor &&
          typeof window.ConnectionMonitor.onChange === 'function') {
        window.ConnectionMonitor.onChange(function (snap) {
          if (snap && snap.status === 'online') {
            try { OfflineOutbox.flush().catch(function () {}); } catch (_) {}
          }
        });
      }
    } catch (_) { /* best-effort */ }
    try {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker
          && typeof navigator.serviceWorker.addEventListener === 'function') {
        navigator.serviceWorker.addEventListener('message', function (ev) {
          try {
            if (ev && ev.data && ev.data.type === 'td-outbox-flush') {
              OfflineOutbox.flush().catch(function () {});
            }
          } catch (_) { /* best-effort */ }
        });
      }
    } catch (_) { /* best-effort */ }
    try {
      setTimeout(function () {
        // A COLD BOOT WITH NO LINK IS NOT A RETRY. Flushing here while the
        // monitor already says offline spent one of the item's eight attempts
        // on a call that could only fail — and on a flaky link that is how a
        // queued trip save reached its budget without ever meeting a server.
        // The `online` transition above is the trigger for that case.
        try {
          if (typeof window !== 'undefined' && window.ConnectionMonitor &&
              typeof window.ConnectionMonitor.getSnapshot === 'function') {
            var snap = window.ConnectionMonitor.getSnapshot();
            if (snap && snap.status === 'offline') return;
          }
        } catch (_) { /* no monitor — flush as before */ }
        // SIGNING BACK IN IS THE ONLY THING THAT CLEARS AN AUTH BLOCK. flush()
        // walks PENDING items, so an item blocked while the session had expired
        // was reopened only when some OTHER write replayed successfully — with
        // nothing else queued it stayed blocked forever: payload intact, listed
        // in the network panel as failed, and unreachable, because no surface
        // wires retryBlocked(). A boot on a live link is the evidence the session
        // is usable again, so re-arm exactly those and then flush.
        try {
          OfflineOutbox.retryBlocked({ reasons: ['auth'] })
            .catch(function () { /* storage unavailable — flush anyway */ })
            .then(function () { OfflineOutbox.flush().catch(function () {}); });
        } catch (_) { OfflineOutbox.flush().catch(function () {}); }
      }, 600);
    } catch (_) { /* best-effort */ }
  }

  // Request a Background Sync wake-up for the outbox tag (best-effort;
  // no-op where the API is unavailable). Called after enqueue + failed
  // flush so the browser retries even with the tab closed.
  function _requestSync() {
    try {
      if (typeof navigator === 'undefined' || !navigator.serviceWorker
          || !navigator.serviceWorker.ready || typeof navigator.serviceWorker.ready.then !== 'function') {
        return;
      }
      navigator.serviceWorker.ready.then(function (reg) {
        if (reg && reg.sync && typeof reg.sync.register === 'function') {
          return reg.sync.register('td-outbox-flush');
        }
        return null;
      }).catch(function () {});
    } catch (_) { /* best-effort */ }
  }

  if (typeof window !== 'undefined') {
    window.OfflineOutbox = OfflineOutbox;
  }
  _wire();
})();
