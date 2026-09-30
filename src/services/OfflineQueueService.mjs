/**
 * src/services/OfflineQueueService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Offline Mutation & Request Queueing System.
 *
 * Provides resilient, optimistic queueing when the app is offline or in
 * Flight Mode. Outgoing mutations (gear checklist states, journal entries,
 * preference changes, route notes) are enqueued to persistent local storage
 * and automatically replayed with handlers upon network restoration.
 *
 * Conforms to ADR-001 Zero-Telemetry and Local-First architecture.
 *
 * ============================================================================
 * GIVING UP IS REPORTED, NEVER SILENT (the 3-attempt contract)
 * ============================================================================
 * A mutation is attempted once per `flush()`, and retried while its handler
 * keeps throwing — up to `MAX_ATTEMPTS` (3) attempts in total. What happens AT
 * the ceiling is the whole point of this record:
 *
 *   - the item is NOT discarded. It stays in `offline_mutations_v1` with
 *     `failedAt` + `lastError`, so the app never quietly drops work the user
 *     asked for;
 *   - the surface that enqueued it is told ONCE, through
 *     `registerFailureHandler(type, fn)` — the gear closet releases the
 *     delete's tombstone there, so an item the user believes is gone comes
 *     back on screen WITH the explanation, instead of resurfacing days later
 *     when the tombstone silently aged out;
 *   - it stops counting as pending and starts counting as FAILED
 *     (`getFailedCount()`), which is the durable half: the footer's network
 *     popover reports it even after a reload and even when the panel that
 *     enqueued it never mounts again;
 *   - it is retried only when the connection state genuinely changes —
 *     `start()` (a new session), the `online` transitions, and the deferred
 *     drain `registerHandler()` schedules all pass
 *     `flush({ includeFailed: true })` — or when a surface calls
 *     `retryFailed()`. A plain `flush()` never loops on abandoned work.
 *
 * `remove(id)` is the only way an item leaves the queue: a confirmed replay, a
 * user who deletes the item again (the replay is idempotent — `persisted:
 * false` on a row that is already gone is success there), or the record being
 * cleared deliberately.
 */

const STORAGE_KEY = 'offline_mutations_v1';
/** Total attempts per item before it is marked failed instead of retried. */
const MAX_ATTEMPTS = 3;
const _handlers = new Map();
const _failureHandlers = new Map();
const _subscribers = new Set();
let _isFlushing = false;
let _started = false;

function _getRawStorage() {
  try {
    return (typeof window !== 'undefined' && window.localStorage) || (typeof globalThis !== 'undefined' && globalThis.localStorage) || null;
  } catch (_) {
    return null;
  }
}

function _loadQueue() {
  try {
    const ls = _getRawStorage();
    if (!ls) return [];
    const raw = ls.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function _saveQueue(queue) {
  try {
    const ls = _getRawStorage();
    if (!ls) return;
    ls.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch (_) {}
}

function _emitChange() {
  const q = _loadQueue();
  _subscribers.forEach(fn => {
    try { fn(q); } catch (_) {}
  });
}

function enqueue(type, payload, meta = {}) {
  if (!type || typeof type !== 'string') throw new Error('OfflineQueueService: type must be a string');
  const item = {
    id: 'mut_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
    type,
    payload: payload || {},
    meta: meta || {},
    createdAt: Date.now(),
    attempts: 0,
  };
  const q = _loadQueue();
  q.push(item);
  _saveQueue(q);
  _emitChange();
  return item.id;
}

function getQueue() {
  return _loadQueue();
}

function getPendingCount() {
  // Abandoned items are REPORTED state, not pending work: they are counted by
  // `getFailedCount()` instead, so the footer can say "N failed" without also
  // claiming those items are still being retried.
  return _loadQueue().filter((item) => !item.failedAt).length;
}

/** Every item the queue gave up on, in queue order (payload + reason intact). */
function getFailed() {
  return _loadQueue().filter((item) => item.failedAt);
}

function getFailedCount() {
  return getFailed().length;
}

function remove(id) {
  if (!id) return;
  const q = _loadQueue();
  const next = q.filter(item => item.id !== id);
  _saveQueue(next);
  _emitChange();
}

function clearQueue() {
  _saveQueue([]);
  _emitChange();
}

function registerFailureHandler(type, handlerFn) {
  if (typeof type !== 'string' || typeof handlerFn !== 'function') return;
  _failureHandlers.set(type, handlerFn);
}

function unregisterFailureHandler(type) {
  _failureHandlers.delete(type);
}

/**
 * Tell the owning surface that an item reached the attempt ceiling. Called
 * once per abandonment — a `flush({ includeFailed: true })` retry that fails
 * again reports again, because a second give-up is a second event.
 */
function _notifyFailure(item) {
  const handler = _failureHandlers.get(item.type);
  if (typeof handler !== 'function') return;
  try {
    handler({
      id: item.id,
      type: item.type,
      payload: item.payload,
      meta: item.meta,
      attempts: item.attempts,
      error: item.lastError,
      failedAt: item.failedAt,
    });
  } catch (_) { /* a reporter must never break the queue */ }
}

function registerHandler(type, handlerFn) {
  if (typeof type !== 'string' || typeof handlerFn !== 'function') return;
  _handlers.set(type, handlerFn);
  // Registering a handler is the moment a PERSISTED intent becomes actionable,
  // so it is a drain trigger in its own right. Without this the queue only
  // ever flushed on an `online` / connection-change event, so work queued
  // before the last reload sat untouched until the user's network happened to
  // toggle — which for a delete means the item stayed on the server and came
  // back on the next fetch, with nothing to explain the gap.
  //
  // Best-effort and non-blocking: a handler may be registered very early, long
  // before the surfaces that need it have mounted, and `flush()` already
  // preserves any item whose handler is still missing.
  //
  // `setTimeout` itself is probed, not just the flush: this is a service that
  // runs in bare sandboxes as well as the browser, and a bare ReferenceError
  // here would propagate out of `registerHandler` and take the caller with it —
  // registering a handler must never be able to fail.
  //
  // It retries ABANDONED items too: this is the moment they become retryable
  // again (their handler did not exist when the last session gave up, or the
  // panel that owns them was not part of that session at all).
  if (typeof setTimeout === 'function') {
    setTimeout(() => {
      try { flush({ includeFailed: true }); } catch (_) { /* best-effort */ }
    }, 0);
  } else {
    try { flush({ includeFailed: true }); } catch (_) { /* best-effort */ }
  }
}

function unregisterHandler(type) {
  _handlers.delete(type);
}

/**
 * Run the queue once. Each actionable item gets ONE attempt per call.
 *
 * `options.includeFailed` is the recovery switch: it also attempts the items a
 * previous call abandoned. Only the connection-state triggers (`start()`, the
 * `online` listeners, the deferred drain in `registerHandler`) and
 * `retryFailed()` pass it — a plain flush must never loop on work that has
 * already been reported as failed.
 */
async function flush(options = {}) {
  const includeFailed = options.includeFailed === true;
  if (_isFlushing) return { processed: 0, remaining: getPendingCount(), failed: getFailedCount() };
  _isFlushing = true;
  let processed = 0;

  try {
    const queue = _loadQueue();
    if (queue.length === 0) {
      _isFlushing = false;
      return { processed: 0, remaining: 0, failed: 0 };
    }

    const remaining = [];
    for (const item of queue) {
      // Abandoned work is preserved verbatim unless a recovery trigger asked
      // for it — never dropped, never silently retried.
      if (item.failedAt && !includeFailed) {
        remaining.push(item);
        continue;
      }
      const handler = _handlers.get(item.type);
      if (!handler) {
        // No registered handler yet; preserve item for later
        remaining.push(item);
        continue;
      }
      try {
        item.attempts += 1;
        await handler(item.payload, item.meta);
        processed += 1;
      } catch (err) {
        if (item.attempts < MAX_ATTEMPTS) {
          // Retry on the next drain — the ceiling is not reached yet.
          remaining.push(item);
          continue;
        }
        // Ceiling reached. KEEP the item, record why, and tell its owner: an
        // intent that can never land is the user's to know about, and the
        // record is what stops the app from reporting work it gave up on.
        item.failedAt = Date.now();
        item.lastError = String((err && err.message) || err || 'failed').slice(0, 200);
        remaining.push(item);
        _notifyFailure(item);
      }
    }

    _saveQueue(remaining);
    _emitChange();
    return {
      processed,
      remaining: remaining.filter((item) => !item.failedAt).length,
      failed: remaining.filter((item) => item.failedAt).length,
    };
  } finally {
    _isFlushing = false;
  }
}

/** Retry every abandoned item once the connection is usable again. */
async function retryFailed() {
  return flush({ includeFailed: true });
}

function onChange(fn) {
  if (typeof fn !== 'function') return () => {};
  _subscribers.add(fn);
  return () => { _subscribers.delete(fn); };
}

function start() {
  if (_started) return;
  _started = true;
  if (typeof window !== 'undefined') {
    // Drain anything a previous session left behind. `start()` runs on boot,
    // which is the one moment a queue persisted by a session that ended
    // mid-write can still be honoured — the `online` listeners below only fire
    // on a TRANSITION, so a device that was already online when the app closed
    // would otherwise never drain it at all.
    //
    // Abandoned items are included: a session boundary is a connection boundary
    // (the app was closed, the network may be fine now), and an abandoned
    // delete that is never retried is the silent loss this record exists to
    // prevent.
    try { flush({ includeFailed: true }); } catch (_) {}
    window.addEventListener('online', () => {
      try { flush({ includeFailed: true }); } catch (_) {}
    });
    if (window.ConnectionMonitor && typeof window.ConnectionMonitor.onChange === 'function') {
      window.ConnectionMonitor.onChange((snap) => {
        if (snap && snap.status === 'online') {
          try { flush({ includeFailed: true }); } catch (_) {}
        }
      });
    }
  }
}

const OfflineQueueService = {
  start,
  enqueue,
  getQueue,
  getPendingCount,
  getFailed,
  getFailedCount,
  remove,
  clearQueue,
  registerHandler,
  unregisterHandler,
  registerFailureHandler,
  unregisterFailureHandler,
  retryFailed,
  flush,
  onChange,
  MAX_ATTEMPTS,
};

if (typeof window !== 'undefined') {
  window.OfflineQueueService = OfflineQueueService;
  try {
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => start(), { once: true });
    } else {
      start();
    }
  } catch (_) {}
}

export default OfflineQueueService;
export { OfflineQueueService };
