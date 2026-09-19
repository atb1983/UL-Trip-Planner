/**
 * src/shell/chrome/OfflineBlockedModal.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Blocking modal shown when offline support is disabled and the app is
 * offline. Unlike the dismissible OfflineGate banner, this modal blocks
 * all interaction until connectivity is restored.
 *
 * The modal is injected into document.body once (lazy) and toggled via
 * show/hide functions exposed on window for cross-module consumption
 * (NetworkConfigPanel, OfflineGate).
 *
 * Tests: src/shell/chrome/OfflineBlockedModal.tests.js
 */

function _obmT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* best-effort */ }
  return fallback;
}

var _modalEl = null;
var _visible = false;
var _wired = false;
var _onlineEpoch = 0;

function _obmIsOnline() {
  try {
    if (typeof window !== 'undefined' && window.ConnectionMonitor && typeof window.ConnectionMonitor.getSnapshot === 'function') {
      return window.ConnectionMonitor.getSnapshot().status !== 'offline';
    }
  } catch (_) { /* fall through */ }
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  } catch (_) { return true; }
}

function _obmEnsureModal() {
  if (_modalEl && _modalEl.isConnected) return _modalEl;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' ||
      !document.body || typeof document.body.appendChild !== 'function') {
    return null;
  }
  try {
    var el = document.createElement('div');
    el.id = 'offline-blocked-modal';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', _obmT('network.offlineSupport.blocked.title', "You're offline"));
    el.hidden = true;
    el.innerHTML =
      '<div class="obm-backdrop"></div>' +
      '<div class="obm-panel">' +
        '<div class="obm-icon" aria-hidden="true">📡</div>' +
        '<h2 class="obm-title"></h2>' +
        '<p class="obm-body"></p>' +
        '<button type="button" class="obm-retry"></button>' +
      '</div>';
    document.body.appendChild(el);

    var titleEl = el.querySelector('.obm-title');
    var bodyEl = el.querySelector('.obm-body');
    var retryBtn = el.querySelector('.obm-retry');
    if (titleEl) titleEl.textContent = _obmT('network.offlineSupport.blocked.title', "You're offline");
    if (bodyEl) bodyEl.textContent = _obmT('network.offlineSupport.blocked.body', 'Offline features are disabled. Connect to the internet or enable offline support in Network settings.');
    if (retryBtn) {
      retryBtn.textContent = _obmT('network.offlineSupport.blocked.retry', '↻ Retry');
      retryBtn.addEventListener('click', function () { _obmRetry(); });
    }

    // Escape key dismissal (retries instead of hiding — the user must go online).
    el.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Escape' && ev.target && ev.target.closest) {
        ev.stopPropagation();
        _obmRetry();
      }
    });

    _modalEl = el;
    return el;
  } catch (_) { return null; }
}

function _obmRetry() {
  if (_obmIsOnline()) {
    _obmHide();
    return;
  }
  // Probe the server like OfflineGate does.
  var settled = false;
  var finish = function (ok) {
    if (settled) return;
    settled = true;
    if (ok) {
      try {
        if (window.ConnectionMonitor && typeof window.ConnectionMonitor.reportError === 'function') {
          window.ConnectionMonitor.reportError(null);
        }
      } catch (_) { /* best-effort */ }
      _obmHide();
    } else {
      try {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(
            _obmT('network.offlineSupport.blocked.stillOffline', 'Still offline — check your connection and try again.'),
            'warning');
        }
      } catch (_) { /* best-effort */ }
    }
  };
  try {
    if (typeof fetch !== 'function') { finish(false); return; }
    var timeout = setTimeout(function () { finish(false); }, 5000);
    fetch('/api/health/live', { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(function (r) { clearTimeout(timeout); finish(!!(r && r.ok)); })
      .catch(function () { clearTimeout(timeout); finish(false); });
  } catch (_) { finish(false); }
}

function _obmHide() {
  _visible = false;
  if (_modalEl) {
    try { _modalEl.hidden = true; } catch (_) { /* already gone */ }
  }
  // Re-enable scroll if it was locked.
  try { document.body.style.overflow = ''; } catch (_) { /* best-effort */ }
}

function _obmShow() {
  var el = _obmEnsureModal();
  if (!el) return;
  _visible = true;
  try {
    el.hidden = false;
    // Lock scroll behind the modal.
    document.body.style.overflow = 'hidden';
    // Focus the retry button.
    var retryBtn = el.querySelector('.obm-retry');
    if (retryBtn && typeof retryBtn.focus === 'function') {
      setTimeout(function () { retryBtn.focus(); }, 50);
    }
  } catch (_) { /* best-effort */ }
}

// Called by OfflineGate / NetworkConfigPanel to show the blocking modal
// when allowOfflineSupport is false and the app goes offline.
function showOfflineBlockedModal() {
  _obmShow();
}

function hideOfflineBlockedModal() {
  _obmHide();
}

// Subscribe to ConnectionMonitor — auto-dismiss when back online.
function _obmHandleSnapshot(snap) {
  if (snap && snap.status === 'offline') {
    if (_visible) return; // already showing
    // Check if offline support is disabled.
    var nm = window.NetworkMonitor;
    var mode = (nm && typeof nm.getMode === 'function') ? nm.getMode() : null;
    if (mode && mode.allowOfflineSupport === false) {
      _obmShow();
    }
  } else {
    _onlineEpoch += 1;
    if (_visible) _obmHide();
  }
}

function _obmBoot() {
  if (_wired) return;
  _wired = true;
  try {
    if (typeof window !== 'undefined' && window.ConnectionMonitor && typeof window.ConnectionMonitor.onChange === 'function') {
      window.ConnectionMonitor.onChange(_obmHandleSnapshot);
    }
  } catch (_) { /* best-effort */ }
}

// Expose on window for cross-module use (AGENTS.md §8: sanctioned window bridge).
if (typeof window !== 'undefined') {
  window.showOfflineBlockedModal = showOfflineBlockedModal;
  window.hideOfflineBlockedModal = hideOfflineBlockedModal;
  window.__obmBoot = _obmBoot;
}

// Auto-boot.
_obmBoot();
