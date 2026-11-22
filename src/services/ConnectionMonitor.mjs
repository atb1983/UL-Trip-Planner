/**
 * src/services/ConnectionMonitor.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * PR-R1.10 task 1 — Unified connectivity observer.
 *
 * Single reactive source of truth for browser connectivity. Panels and
 * widgets subscribe to it instead of parsing `navigator.connection` or
 * `navigator.onLine` themselves, so every surface reports the same
 * online/degraded/offline state.
 *
 *   STATUS: 'online'   — navigator.onLine === true, no slow-connection signal
 *   STATUS: 'degraded' — online but effectiveType ∈ {slow-2g, 2g} or saveData
 *   STATUS: 'offline'  — navigator.onLine === false (or onLine undefined)
 *
 * Behavior:
 *   1. Computes state from `navigator.onLine`, `navigator.connection?.effectiveType`,
 *      and `navigator.connection?.saveData` (when present). Browsers that omit
 *      `navigator.connection` degrade to online/offline only — the degraded tier
 *      is best-effort and falls open safely.
 *   2. Listens to `online` / `offline` window events and `connectionchange`
 *      (the Network Information API 'change' event) so state stays fresh.
 *   3. Emits a `connectionChange` event (subscriber notification) with the new
 *      snapshot. Unsubscribing returns a no-op unsubscribe for callers that
 *      call it defensively.
 *   4. Bridges to the dashboard connection badge through the single
 *      `globalUpdateStatusBadges()` call path on every state transition, so the
 *      badge becomes a consumer of this monitor rather than maintaining its own
 *      parsing. The call is guarded: missing badge function is a no-op.
 *   5. `start()` is idempotent and safe to call from a module boot block or a
 *      controller; `stop()` removes listeners and resets the last-known state.
 *   6. Exposes a `lastError` DTO (`{ code, message, at }`, or null). The
 *      offline-aware fetch wrapper (PR-R1.10 task 2) reports stable network
 *      error codes here via `reportError()` so UI surfaces can read one
 *      structured error slot instead of re-parsing raw fetch failures.
 *
 * Usage:
 *   import { ConnectionMonitor } from './ConnectionMonitor.mjs';
 *   ConnectionMonitor.start();
 *   const off = ConnectionMonitor.onChange(snap => render(snap.status));
 *   const snap = ConnectionMonitor.getSnapshot(); // { status, online, effectiveType, saveData, changedAt, lastError }
 *
 * Singleton: attaches to `window.ConnectionMonitor` when a window exists.
 * This is the SINGLE sanctioned service window-bridge in the app (see
 * AGENTS.md §8): the shell's module blocks share scope, so in-block
 * consumers (ChromeMounts) and classic/pre-boot surfaces (DashboardController,
 * js/offline-aware-fetch) reach the singleton through `window.ConnectionMonitor`.
 * All other services are plain ESM exports — no window attachment. Tests run
 * the source in a vm sandbox via the exported binding, so the ESM export is
 * retained.
 */

const STATUS = Object.freeze({ ONLINE: 'online', DEGRADED: 'degraded', OFFLINE: 'offline' });

const _subscribers = new Set();
let _started = false;
let _lastSnapshot = null;
let _lastError = null; // { code, message, at } — reported by the offline-aware fetch wrapper
let _forcedStatus = null; // DEV-only override (offline sim) — wins over computed status
// Auto-offline fallback: after repeated server/network failures while the
// browser is online, switch to read-only offline mode and probe for recovery.
// Manual _forcedStatus (dev sim / explicit control) always wins.
let _autoServerOffline = false;
let _consecutiveServerFailures = 0;
let _autoRecoveryTimer = null;
const AUTO_OFFLINE_FAILURE_THRESHOLD = 3;
const AUTO_OFFLINE_RECOVERY_MS = 10000;

function _getNavigator() {
  try { return typeof navigator !== 'undefined' ? navigator : null; } catch (_) { return null; }
}

function _getConnection() {
  const nav = _getNavigator();
  if (!nav) return null;
  try {
    return nav.connection || nav.mozConnection || nav.webkitConnection || null;
  } catch (_) { return null; }
}

function _isOnline() {
  const nav = _getNavigator();
  if (!nav) return true; // non-browser environment: assume online, fail open
  try {
    return nav.onLine !== false;
  } catch (_) { return true; }
}

function _getEffectiveType() {
  const conn = _getConnection();
  if (!conn) return '';
  try { return typeof conn.effectiveType === 'string' ? conn.effectiveType : ''; } catch (_) { return ''; }
}

function _isSaveData() {
  const conn = _getConnection();
  if (!conn) return false;
  try { return conn.saveData === true; } catch (_) { return false; }
}

function _computeStatus() {
  // DEV-only override (offline simulator): when set, report it verbatim so
  // the footer dot + offline-mode banner react exactly like a real network
  // drop. Only the dev tooling (topbar mock selector "Offline" scenario)
  // ever sets this — production paths never touch it.
  if (_forcedStatus) return _forcedStatus;
  if (!_isOnline()) return STATUS.OFFLINE;
  if (_autoServerOffline) return STATUS.OFFLINE;
  const et = _getEffectiveType();
  if (et === 'slow-2g' || et === '2g' || _isSaveData()) return STATUS.DEGRADED;
  return STATUS.ONLINE;
}

function _buildSnapshot() {
  return {
    status: _computeStatus(),
    online: _isOnline(),
    effectiveType: _getEffectiveType(),
    saveData: _isSaveData(),
    changedAt: Date.now(),
    lastError: _lastError ? { ..._lastError } : null,
  };
}

function _emit(snapshot) {
  _subscribers.forEach(fn => {
    try { fn(snapshot); } catch (_) { /* subscriber errors are isolated */ }
  });
  // Single badge-update path — the dashboard connection badge consumes monitor state.
  try {
    if (typeof window !== 'undefined' && typeof window.globalUpdateStatusBadges === 'function') {
      window.globalUpdateStatusBadges();
    }
  } catch (_) { /* badge function absent or throwing — non-fatal */ }
}

function _refresh() {
  const snapshot = _buildSnapshot();
  const changed = !_lastSnapshot || _lastSnapshot.status !== snapshot.status
    || _lastSnapshot.effectiveType !== snapshot.effectiveType
    || _lastSnapshot.saveData !== snapshot.saveData;
  _lastSnapshot = snapshot;
  if (changed) _emit(snapshot);
  return snapshot;
}

function _handleOnline() { _refresh(); }
function _handleOffline() { _refresh(); }
function _handleConnectionChange() { _refresh(); }

function _installListeners() {
  try {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', _handleOnline);
      window.addEventListener('offline', _handleOffline);
    }
  } catch (_) {}
  const conn = _getConnection();
  try {
    if (conn && typeof conn.addEventListener === 'function') {
      conn.addEventListener('change', _handleConnectionChange);
    }
  } catch (_) {}
}

function _uninstallListeners() {
  try {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', _handleOnline);
      window.removeEventListener('offline', _handleOffline);
    }
  } catch (_) {}
  const conn = _getConnection();
  try {
    if (conn && typeof conn.removeEventListener === 'function') {
      conn.removeEventListener('change', _handleConnectionChange);
    }
  } catch (_) {}
}

function start() {
  if (_started) return getSnapshot();
  _started = true;
  _installListeners();
  return _refresh();
}

function stop() {
  if (!_started) return;
  _started = false;
  _uninstallListeners();
  _lastSnapshot = null;
  _lastError = null;
  _forcedStatus = null;
  _autoServerOffline = false;
  _consecutiveServerFailures = 0;
  _clearAutoRecoveryTimer();
}

function getSnapshot() {
  if (!_lastSnapshot) _lastSnapshot = _buildSnapshot();
  return { ..._lastSnapshot };
}

function getStatus() {
  return getSnapshot().status;
}

function _clearAutoRecoveryTimer() {
  if (_autoRecoveryTimer) { clearTimeout(_autoRecoveryTimer); _autoRecoveryTimer = null; }
}

function _probeServerRecovery() {
  _clearAutoRecoveryTimer();
  if (!_autoServerOffline || _forcedStatus) return;
  if (!_isOnline()) { _autoServerOffline = false; _consecutiveServerFailures = 0; _refresh(); return; }
  if (typeof fetch !== 'function') return;
  fetch('/api/health/live', { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) {
      if (r && r.ok) {
        _autoServerOffline = false;
        _consecutiveServerFailures = 0;
        reportError(null);
        return;
      }
      _scheduleAutoRecoveryProbe();
    })
    .catch(function () { _scheduleAutoRecoveryProbe(); });
}

function _scheduleAutoRecoveryProbe() {
  _clearAutoRecoveryTimer();
  if (!_autoServerOffline || _forcedStatus || typeof setTimeout !== 'function') return;
  _autoRecoveryTimer = setTimeout(function () {
    _autoRecoveryTimer = null;
    _probeServerRecovery();
  }, AUTO_OFFLINE_RECOVERY_MS);
  try { if (_autoRecoveryTimer && typeof _autoRecoveryTimer.unref === 'function') _autoRecoveryTimer.unref(); } catch (_) { /* browser */ }
}

function _setAutoServerOffline(active) {
  const next = !!active;
  if (next === _autoServerOffline) {
    if (next) _scheduleAutoRecoveryProbe();
    return;
  }
  _autoServerOffline = next;
  if (next) _scheduleAutoRecoveryProbe();
  else _clearAutoRecoveryTimer();
}

// Report a stable network error DTO (e.g. { code: 'OFFLINE' | 'TIMEOUT' |
// 'NETWORK', message }) from the fetch wrapper. Stored in the snapshot's
// lastError slot; cleared to null on the next successful refresh.
function reportError(dto) {
  const valid = (dto && typeof dto === 'object' && typeof dto.code === 'string');
  _lastError = valid
    ? { code: dto.code, message: typeof dto.message === 'string' ? dto.message : '', at: Date.now() }
    : null;

  if (!valid) {
    // Explicit clear means a successful recovery/success signal.
    _consecutiveServerFailures = 0;
    if (_autoServerOffline) _setAutoServerOffline(false);
    return _refresh();
  }

  const code = dto.code;
  const serverFailure = code === 'NETWORK' || code === 'TIMEOUT' || code === 'SERVICE_UNAVAILABLE' || code === 'DATABASE_UNAVAILABLE';
  if (serverFailure && _isOnline() && !_forcedStatus) {
    _consecutiveServerFailures += 1;
    if (_consecutiveServerFailures >= AUTO_OFFLINE_FAILURE_THRESHOLD) {
      _setAutoServerOffline(true);
    }
  } else if (code === 'OFFLINE') {
    // Browser is offline; auto server-failure state is irrelevant.
    _consecutiveServerFailures = 0;
  }
  return _refresh();
}

function onChange(fn) {
  if (typeof fn !== 'function') return () => {};
  _subscribers.add(fn);
  return () => { _subscribers.delete(fn); };
}

// DEV-only: force the reported status regardless of the real network state
// (offline simulator). Accepts a STATUS value or null to clear the override.
// Emits on change like any refresh. Never called from production paths.
function setForcedStatus(status) {
  if (status !== null && status !== STATUS.ONLINE && status !== STATUS.DEGRADED && status !== STATUS.OFFLINE) {
    return getSnapshot(); // invalid — ignore, keep the current override
  }
  _forcedStatus = status;
  return _refresh();
}

const ConnectionMonitor = {
  STATUS,
  start,
  stop,
  getSnapshot,
  getStatus,
  reportError,
  onChange,
  setForcedStatus,
  // Testing hook — recompute + emit without waiting for a real event. Mirrors
  // WindowNetworkMonitorService._broadcast: safe to expose because it runs the
  // same path as the real listeners.
  refresh: _refresh,
  computeStatus: _computeStatus,
};

if (typeof window !== 'undefined') {
  window.ConnectionMonitor = ConnectionMonitor;
  // Boot on first tick after DOM load. If already past DOMContentLoaded,
  // start immediately so late-including surfaces still get a snapshot.
  try {
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => start(), { once: true });
    } else {
      start();
    }
  } catch (_) { /* start lazily — non-fatal */ }
}

export default ConnectionMonitor;
export { ConnectionMonitor };
