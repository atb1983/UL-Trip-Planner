/**
 * src/services/WindowNetworkMonitorService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 65: Network bandwidth tracking + WiFi-only gate.
 *
 * Single globalThis singleton (window.NetworkMonitor) that:
 *   1. WRAPS window.fetch — counts upBytes (request body size) + downBytes
 *      (response body size) for every call.
 *   2. GATES on cellular — when mode.allowMobileData=false AND
 *      navigator.connection.type is 'cellular' (Chrome/Edge) OR
 *      effectiveType is /(slow-2g|2g)/ (best-effort across browsers),
 *      the fetch rejects with a NetworkGatedError.
 *   3. BROADCASTS — subscribers (the dialog, the Preferences tile) receive
 *      a {downKbps, upKbps, sessionDownBytes, sessionUpBytes,
 *      requestCount, alltimeDown, alltimeUp, alltimeCount} snapshot
 *      every 1 second.
 *   4. PERSISTS — every 5 seconds (and on visibilityhidden + pagehide),
 *      a batched POST to /api/user/network-totals flushes the in-memory
 *      pending accumulator to Mongo via atomic $inc. sendBeacon handles
 *      the pagehide path so the unload-flush survives even when fetch
 *      would be cancelled.
 *   5. STORES — mode + last-known server snapshot live in localStorage
 *      via the Storage.mjs `network` namespace (registered by this PR).
 *
 * Design decisions:
 *   • Async clone.arrayBuffer() — does NOT await before returning the
 *     original response. The duplicated body read happens off the
 *     caller's hot path so TTFB is preserved. (See thinker gemini
 *     review — synchronous clone awaits would force the entire body
 *     to download before the caller sees the headers.)
 *   • Best-effort cellular detection — Safari + Firefox return
 *     navigator.connection.type === 'unknown' (not 'cellular'), and
 *     some private-mode browsers omit navigator.connection entirely.
 *     The `_isCellular()` helper returns false on those paths so the
 *     gate falls open naturally; the UI shows a banner explaining
 *     the trade-off so the user knows why the gate is a hint, not
 *     a hard wall.
 *   • Race-safe pending-flush — the in-memory _alltimePending is
 *     read-and-clear on flush. If POST fails (network down, 5xx),
 *     the delta is restored so no byte accounting is lost (the user's
 *     totals stay accurate even during transient outages).
 *
 * The singleton boots automatically on DOMContentLoaded. The dialog
 * (smc-network-stats) and the Preferences tile read from getSnapshot()
 * and listen via onUpdate(fn) — they're consumers, not the source of
 * truth.
 *
 * Usage:
 *   window.NetworkMonitor.start()
 *   window.NetworkMonitor.setMode({ allowMobileData: false })
 *   window.NetworkMonitor.getSnapshot()
 *   window.NetworkMonitor.onUpdate(snap => renderUI(snap))
 */
const DEFAULT_MODE = { allowMobileData: true };
const FLUSH_INTERVAL_MS = 5000;
const SAMPLE_INTERVAL_MS = 1000;
const NETWORK_GATED_CODE = 'NETWORK_GATED';

// Per-session in-memory totals (zeroed on stop/resetSession).
const _session = {
  downBytes: 0,
  upBytes: 0,
  requestCount: 0,
  startedAt: 0,
  _windowDownBytes: 0,
  _windowUpBytes: 0,
  _lastSampleAt: 0,
};

// Pending bytes to flush to server (NOT yet on server).
const _alltimePending = { downBytes: 0, upBytes: 0, requestCount: 0 };

// Last server snapshot, populated on dialog open + after each successful flush.
const _alltimeServer = { downBytes: 0, upBytes: 0, requestCount: 0, lastServerSyncAt: 0 };

let _mode = { ...DEFAULT_MODE };
const _subscribers = new Set();
let _flushTimer = null;
let _sampleTimer = null;
let _originalFetch = null;
let _started = false;

function _getStorage() {
  try { return (typeof window !== 'undefined' && window.Storage) || (typeof globalThis !== 'undefined' && globalThis.Storage) || null; } catch (_) { return null; }
}

function _loadModeFromStorage() {
  try {
    const S = _getStorage();
    const pulled = (S && S.network && typeof S.network.getMode === 'function') ? S.network.getMode() : null;
    if (pulled && typeof pulled === 'object' && typeof pulled.allowMobileData === 'boolean') {
      _mode = { ...DEFAULT_MODE, ...pulled };
    }
  } catch (_) { /* localStorage may be quarantined */ }
}

function _saveModeToStorage() {
  try {
    const S = _getStorage();
    if (S && S.network && typeof S.network.setMode === 'function') S.network.setMode(_mode);
  } catch (_) {}
}

function _loadAlltimeServerCache() {
  try {
    const S = _getStorage();
    const pulled = (S && S.network && typeof S.network.getAlltimeServerCache === 'function') ? S.network.getAlltimeServerCache() : null;
    if (pulled && typeof pulled.downBytes === 'number') {
      _alltimeServer = { ..._alltimeServer, ...pulled };
    }
  } catch (_) {}
}

function _saveAlltimeServerCache() {
  try {
    const S = _getStorage();
    if (S && S.network && typeof S.network.setAlltimeServerCache === 'function') S.network.setAlltimeServerCache(_alltimeServer);
  } catch (_) {}
}

function _isCellular() {
  try {
    if (typeof navigator === 'undefined') return false;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return false;
    if (typeof conn.type === 'string' && /^(cellular|wimax)$/i.test(conn.type)) return true;
    if (typeof conn.effectiveType === 'string' && /^(slow-2g|2g)$/i.test(conn.effectiveType)) return true;
    return false;
  } catch (_) { return false; }
}

function _exposesConnectionInfo() {
  try {
    if (typeof navigator === 'undefined') return false;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return !!conn;
  } catch (_) { return false; }
}

function _measureRequestBodySize(init) {
  if (!init || !init.body) return 0;
  try {
    const b = init.body;
    if (typeof b === 'string') return new Blob([b]).size;
    if (b instanceof ArrayBuffer) return b.byteLength;
    if (b instanceof Blob) return b.size;
    if (b instanceof FormData) {
      let bytes = 0;
      try {
        for (const [, v] of b.entries()) {
          if (typeof v === 'string') bytes += new Blob([v]).size;
          else if (v instanceof Blob) bytes += v.size;
          else if (v && typeof v === 'object' && typeof v.size === 'number') bytes += v.size;
        }
      } catch (_) {}
      return bytes;
    }
    if (typeof b === 'object' && typeof b.byteLength === 'number') return b.byteLength;
    return 0;
  } catch (_) { return 0; }
}

function _makeGatedError(message) {
  const err = new Error(message);
  err.name = 'NetworkGatedError';
  err.code = NETWORK_GATED_CODE;
  return err;
}

function _recordSample(downBytes, upBytes) {
  _session.downBytes += downBytes;
  _session.upBytes += upBytes;
  _session.requestCount += 1;
  _session._windowDownBytes += downBytes;
  _session._windowUpBytes += upBytes;
  _alltimePending.downBytes += downBytes;
  _alltimePending.upBytes += upBytes;
  _alltimePending.requestCount += 1;
}

function _recordFailure() {
  _session.requestCount += 1;
  _alltimePending.requestCount += 1;
}

function _buildSnapshot() {
  const now = Date.now();
  const elapsedSec = Math.max(0.001, (now - _session._lastSampleAt) / 1000);
  const downKbps = _session._windowDownBytes / 1024 / elapsedSec;
  const upKbps = _session._windowUpBytes / 1024 / elapsedSec;
  return {
    downKbps,
    upKbps,
    sessionDownBytes: _session.downBytes,
    sessionUpBytes: _session.upBytes,
    sessionRequestCount: _session.requestCount,
    sessionStartedAt: _session.startedAt,
    alltimeDownBytes: _alltimeServer.downBytes + _alltimePending.downBytes,
    alltimeUpBytes: _alltimeServer.upBytes + _alltimePending.upBytes,
    alltimeRequestCount: _alltimeServer.requestCount + _alltimePending.requestCount,
    browserExposesConnection: _exposesConnectionInfo(),
  };
}

function _broadcast() {
  const snapshot = _buildSnapshot();
  _subscribers.forEach(fn => { try { fn(snapshot); } catch (_) { /* subscriber errors are isolated so a single broken handler doesn't break others */ } });
  _session._windowDownBytes = 0;
  _session._windowUpBytes = 0;
  _session._lastSampleAt = Date.now();
}

function _accumulateIsEmpty() {
  return _alltimePending.downBytes === 0 && _alltimePending.upBytes === 0 && _alltimePending.requestCount === 0;
}

function _restoreAccumulator(delta) {
  _alltimePending.downBytes += delta.downBytes;
  _alltimePending.upBytes += delta.upBytes;
  _alltimePending.requestCount += delta.requestCount;
}

async function _doFlush({ viaBeacon }) {
  if (_accumulateIsEmpty()) return;
  const delta = { downBytes: _alltimePending.downBytes, upBytes: _alltimePending.upBytes, requestCount: _alltimePending.requestCount };
  _alltimePending.downBytes = 0;
  _alltimePending.upBytes = 0;
  _alltimePending.requestCount = 0;
  const body = JSON.stringify(delta);
  if (viaBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    // sendBeacon accepts Blob with arbitrary type — Chrome/Firefox deliver the type as-is; Safari sends text/plain.
    try {
      const blob = new Blob([body], { type: 'application/json' });
      // sendBeacon is fire-and-forget — we cannot read the response to restore on failure.
      // Worst-case: a failed beacon-flush loses this delta; the next 5s flush handles it.
      const queued = navigator.sendBeacon('/api/user/network-totals', blob);
      if (!queued) _restoreAccumulator(delta);
    } catch (_) {
      _restoreAccumulator(delta);
    }
    return;
  }
  try {
    if (typeof fetch !== 'function') { _restoreAccumulator(delta); return; }
    const res = await fetch('/api/user/network-totals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    });
    if (res.ok) {
      _alltimeServer.downBytes += delta.downBytes;
      _alltimeServer.upBytes += delta.upBytes;
      _alltimeServer.requestCount += delta.requestCount;
      _alltimeServer.lastServerSyncAt = Date.now();
      _saveAlltimeServerCache();
    } else {
      _restoreAccumulator(delta);
    }
  } catch (_) {
    _restoreAccumulator(delta);
  }
}

function _installFetchHook() {
  if (_originalFetch || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  _originalFetch = window.fetch;  // raw ref (no .bind — preserves identity for reference-equality assertions)
  window.fetch = function (input, init) {
    let upBytes = 0;
    try { upBytes = _measureRequestBodySize(init); } catch (_) {}
    if (!_mode.allowMobileData && _isCellular()) {
      _recordFailure();
      return Promise.reject(_makeGatedError('WiFi-only mode active: cellular data is blocked.'));
    }
    return _originalFetch(input, init).then(response => {
      if (response && typeof response.clone === 'function') {
        // ASYNC clone — MUST NOT await before returning the original
        // response, else TTFB regresses and streaming breaks. The
        // duplicate body read happens off the caller's hot path.
        try {
          const clone = response.clone();
          clone.arrayBuffer().then(buf => _recordSample((buf && buf.byteLength) || 0, upBytes))
                              .catch(() => _recordSample(0, upBytes));
        } catch (_) {
          // clone() synchronous throw (body locked by upstream path).
          // Mirror the async arrayBuffer-reject path so upBytes remains
          // attributed to the request. _recordSample(0, upBytes) increments
          // requestCount by 1 the same way the success path does — but
          // does not claim any downBytes we could not measure.
          _recordSample(0, upBytes);
        }
      } else {
        _recordFailure();
      }
      return response;
    }, (err) => { _recordFailure(); throw err; });
  };
}

function _uninstallFetchHook() {
  if (!_originalFetch || typeof window === 'undefined') return;
  try { window.fetch = _originalFetch; } catch (_) {}
  _originalFetch = null;
}

function _installLifecycleHooks() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') _doFlush({ viaBeacon: true });
    });
    window.addEventListener('pagehide', () => _doFlush({ viaBeacon: true }));
    window.addEventListener('beforeunload', () => _doFlush({ viaBeacon: true }));
  } catch (_) {}
}

function start() {
  if (_started) return;
  _started = true;
  _loadModeFromStorage();
  _loadAlltimeServerCache();
  _installFetchHook();
  _installLifecycleHooks();
  _session.startedAt = Date.now();
  _session._lastSampleAt = Date.now();
  _session._windowDownBytes = 0;
  _session._windowUpBytes = 0;
  if (_flushTimer) { clearInterval(_flushTimer); _flushTimer = null; }
  if (_sampleTimer) { clearInterval(_sampleTimer); _sampleTimer = null; }
  _flushTimer = setInterval(() => _doFlush({ viaBeacon: false }), FLUSH_INTERVAL_MS);
  _sampleTimer = setInterval(_broadcast, SAMPLE_INTERVAL_MS);
}

function stop() {
  if (!_started) return;
  _started = false;
  // Try to flush pending before stopping so any in-flight accumulation reaches the server.
  try { _doFlush({ viaBeacon: true }); } catch (_) {}
  if (_flushTimer) { clearInterval(_flushTimer); _flushTimer = null; }
  if (_sampleTimer) { clearInterval(_sampleTimer); _sampleTimer = null; }
  _uninstallFetchHook();
}

function resetSession() {
  _session.downBytes = 0;
  _session.upBytes = 0;
  _session.requestCount = 0;
  _session.startedAt = Date.now();
  _session._windowDownBytes = 0;
  _session._windowUpBytes = 0;
  _session._lastSampleAt = Date.now();
}

function getSnapshot() { return _buildSnapshot(); }
function getMode() { return { ..._mode }; }
function setMode(patch) {
  if (!patch || typeof patch !== 'object') return getMode();
  _mode = { ..._mode, ...patch };
  _saveModeToStorage();
  return getMode();
}

function onUpdate(fn) {
  if (typeof fn !== 'function') return () => {};
  _subscribers.add(fn);
  return () => { _subscribers.delete(fn); };
}

async function fetchAlltimeFromServer() {
  if (typeof fetch !== 'function') return { ..._alltimeServer };
  try {
    const res = await fetch('/api/user/network-totals', { method: 'GET' });
    if (!res.ok) return { ..._alltimeServer };
    const data = await res.json().catch(() => ({}));
    const merged = {
      downBytes: Number(data && data.downBytes) || 0,
      upBytes: Number(data && data.upBytes) || 0,
      requestCount: Number(data && data.requestCount) || 0,
      lastServerSyncAt: Date.now(),
    };
    _alltimeServer = { ..._alltimeServer, ...merged };
    _saveAlltimeServerCache();
  } catch (_) { /* fall through to cached value */ }
  return { ..._alltimeServer };
}

const NetworkMonitor = {
  start,
  stop,
  resetSession,
  fetchAlltimeFromServer,
  getSnapshot,
  getMode,
  setMode,
  onUpdate,
  // Testing hook (also useful for future on-demand broadcasts): triggers
  // _broadcast manually without waiting for the 1Hz setInterval tick.
  // Stable internal contract — Phase 65 vm-context tests rely on it.
  // Safe to keep exposed: the function runs all subscribers via the same
  // path as the real timer, so it cannot go stale relative to production.
  _broadcast,
  isCellular: _isCellular,
  exposesConnectionInfo: _exposesConnectionInfo,
  NETWORK_GATED_CODE,
};

if (typeof window !== 'undefined') {
  window.NetworkMonitor = NetworkMonitor;
  // Boot on first JS tick (DOMContentLoaded works for classic-script
  // loaders; if the document is already past DOMContentLoaded — e.g.
  // the file is loaded after user interaction — start immediately).
  try {
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => start(), { once: true });
    } else {
      start();
    }
  } catch (_) { /* start lazily — non-fatal */ }
}

export default NetworkMonitor;
export { NetworkMonitor };
