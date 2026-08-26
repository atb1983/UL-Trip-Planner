/**
 * src/shell/chrome/OfflineGate.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Shell-level offline gate (user request: "if OFFLINE, show a modal dialog
 * with a retry button — currently we cannot run or play with the app when
 * it's offline").
 *
 * The app is online-first: auth, trips, weather and every RPC need the
 * server, so when the browser drops offline most surfaces fail with the
 * footer status dot as the only (subtle) signal. This module makes the
 * offline state unmissable with the shared confirm dialog
 * (globalShowConfirmDialogV2 — ModalsController):
 *
 *   - Opens when ConnectionMonitor reports `offline` (transition OR boot).
 *   - Retry: closes the dialog, re-checks the monitor, and — when the
 *     monitor still says offline — probes GET /api/health/live (an
 *     unauthenticated read-only endpoint) for real server reachability.
 *     Online → dialog stays closed; still offline → dialog reopens + a
 *     warning toast.
 *   - Continue offline (cancel): dismisses until the NEXT offline period
 *     (offline → online → offline) — never nags while staying offline.
 *   - Auto-closes the moment the monitor flips back online.
 *
 * Integration: inlined into the shell module block (index-shell.html, after
 * ChromeMounts) and wires itself at load. No window global is added —
 * module-scope only (AGENTS.md §4.1: no ad hoc window.* globals). Reuses
 * the sanctioned window.ConnectionMonitor bridge + the shared modal helper
 * (AGENTS.md §5.3: no new native dialogs).
 *
 * Tests: src/shell/chrome/OfflineGate.tests.js
 */

// ── i18n (same globalT bridge as the footer chrome; EN fallback) ─────────
function _offT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      const v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* best-effort */ }
  return fallback;
}

let _offDialogHandle = null; // { close, confirm } from globalShowConfirmDialogV2
let _offlineEpoch = 0;       // bumps on every online transition — guards stale async
let _offWired = false;

// Monitor status — falls back to navigator.onLine when the monitor isn't
// booted (test sandbox, pre-boot), failing open to ONLINE.
function _offIsOnline() {
  try {
    if (typeof window !== 'undefined' && window.ConnectionMonitor && typeof window.ConnectionMonitor.getSnapshot === 'function') {
      return window.ConnectionMonitor.getSnapshot().status !== 'offline';
    }
  } catch (_) { /* fall through */ }
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  } catch (_) { return true; }
}

function _offCloseDialog() {
  const h = _offDialogHandle;
  _offDialogHandle = null;
  if (h && typeof h.close === 'function') {
    try { h.close(); } catch (_) { /* already closed — no-op */ }
  }
}

function _offShowDialog() {
  if (_offDialogHandle) return; // one offline dialog at a time
  // Never clobber a dialog the user is already interacting with — the
  // shared gconfirm system enforces a singleton overlay per document, so
  // auto-opening here would steal focus from (and remove) their dialog.
  try {
    if (typeof document !== 'undefined' && document.getElementById && document.getElementById('gconfirm-overlay')) return;
  } catch (_) { /* best-effort */ }
  if (typeof window === 'undefined' || typeof window.globalShowConfirmDialogV2 !== 'function') return;
  const epoch = _offlineEpoch;
  const handle = window.globalShowConfirmDialogV2({
    title: _offT('shell.offline.title', "You're offline"),
    message: _offT('shell.offline.message',
      'Trip Dialed needs a connection to save and sync your trips. Your data stays safe on this device — reconnect and try again.'),
    confirmLabel: _offT('shell.offline.retry', '↻ Retry'),
    cancelLabel: _offT('shell.offline.dismiss', 'Continue offline'),
    iconHtml: '📡',
    type: 'warning',
    onConfirm: function () {
      if (epoch === _offlineEpoch) _offRetry(epoch);
    },
  });
  _offDialogHandle = handle;
}

// Retry path: close, re-check the monitor, and when it still says offline
// probe the server so the button is honest (navigator.onLine can be true
// while the server is unreachable, and vice-versa during browser lag).
function _offRetry(epoch) {
  _offCloseDialog();
  if (_offIsOnline()) return; // monitor already flipped back — nothing to probe
  let settled = false;
  const finish = function (ok) {
    if (settled) return;
    settled = true;
    if (epoch !== _offlineEpoch) return; // connectivity changed mid-probe
    if (ok) {
      // Server reachable — nudge the monitor to re-read state (clears the
      // lastError slot + refreshes the snapshot for every surface).
      try {
        if (window.ConnectionMonitor && typeof window.ConnectionMonitor.reportError === 'function') {
          window.ConnectionMonitor.reportError(null);
        } else if (window.ConnectionMonitor && typeof window.ConnectionMonitor.refresh === 'function') {
          window.ConnectionMonitor.refresh();
        }
      } catch (_) { /* best-effort */ }
      _offCloseDialog();
    } else {
      _offShowDialog();
      try {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(
            _offT('shell.offline.stillOffline', 'Still offline — check your connection and try again.'),
            'warning');
        }
      } catch (_) { /* best-effort */ }
    }
  };
  try {
    if (typeof fetch !== 'function') { finish(false); return; }
    // GET /api/health/live — unauthenticated, read-only, same-origin
    // (mirrors resolveApiBaseUrl's same-origin contract in api.service.mjs).
    const timeout = setTimeout(function () { finish(false); }, 5000);
    fetch('/api/health/live', { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(function (r) { clearTimeout(timeout); finish(!!(r && r.ok)); })
      .catch(function () { clearTimeout(timeout); finish(false); });
  } catch (_) { finish(false); }
}

function _offHandleSnapshot(snap) {
  if (snap && snap.status === 'offline') {
    _offShowDialog();
  } else {
    _offlineEpoch += 1;
    _offCloseDialog();
  }
}

// Boot the gate (idempotent): subscribe to the monitor + check the initial
// state so a page that loads while offline gets the dialog immediately.
function globalInitOfflineGate() {
  if (_offWired) return true;
  _offWired = true;
  try {
    if (typeof window !== 'undefined' && window.ConnectionMonitor && typeof window.ConnectionMonitor.onChange === 'function') {
      window.ConnectionMonitor.onChange(_offHandleSnapshot);
    }
  } catch (_) { /* best-effort */ }
  try {
    const snap = (typeof window !== 'undefined' && window.ConnectionMonitor && typeof window.ConnectionMonitor.getSnapshot === 'function')
      ? window.ConnectionMonitor.getSnapshot() : null;
    if (snap && snap.status === 'offline') {
      _offShowDialog();
    } else if (!snap && typeof navigator !== 'undefined' && navigator.onLine === false) {
      // No monitor (test sandbox / pre-boot): fall back to navigator.onLine.
      _offShowDialog();
    }
  } catch (_) { /* best-effort */ }
  return true;
}

// Wire at module load. The shell module block executes after the document
// is parsed and ConnectionMonitor has started (index-shell.html), so the
// dialog helpers (ModalsController classic script) and the monitor bridge
// are both available.
globalInitOfflineGate();
