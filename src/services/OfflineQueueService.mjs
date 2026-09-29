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
 */

const STORAGE_KEY = 'offline_mutations_v1';
const _handlers = new Map();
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
  return _loadQueue().length;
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
  if (typeof setTimeout === 'function') {
    setTimeout(() => {
      try { flush(); } catch (_) { /* best-effort */ }
    }, 0);
  } else {
    try { flush(); } catch (_) { /* best-effort */ }
  }
}

function unregisterHandler(type) {
  _handlers.delete(type);
}

async function flush() {
  if (_isFlushing) return { processed: 0, remaining: getPendingCount() };
  _isFlushing = true;
  let processed = 0;

  try {
    const queue = _loadQueue();
    if (queue.length === 0) {
      _isFlushing = false;
      return { processed: 0, remaining: 0 };
    }

    const remaining = [];
    for (const item of queue) {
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
        // Retry up to 3 times before deferring
        if (item.attempts < 3) {
          remaining.push(item);
        }
      }
    }

    _saveQueue(remaining);
    _emitChange();
    return { processed, remaining: remaining.length };
  } finally {
    _isFlushing = false;
  }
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
    try { flush(); } catch (_) {}
    window.addEventListener('online', () => {
      try { flush(); } catch (_) {}
    });
    if (window.ConnectionMonitor && typeof window.ConnectionMonitor.onChange === 'function') {
      window.ConnectionMonitor.onChange((snap) => {
        if (snap && snap.status === 'online') {
          try { flush(); } catch (_) {}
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
  remove,
  clearQueue,
  registerHandler,
  unregisterHandler,
  flush,
  onChange,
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
