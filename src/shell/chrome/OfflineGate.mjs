/**
 * src/shell/chrome/OfflineGate.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Shell-level offline mode (offline-app proposal §0.4/§3.1 — replaces the
 * original blocking modal with a dismissible, non-blocking banner).
 *
 * The app is online-first: auth, trips, weather and every RPC need the
 * server. When the browser drops offline the app now stays usable in
 * READ-ONLY OFFLINE MODE — shell + cached public data (weather/astro/
 * geocode) render, local drafts stay local, and writes upload later
 * (outbox — offline-app implementation, 2026-08). This module surfaces
 * that state with a banner pinned above the footer strip (next to the
 * existing footer status dot):
 *
 *   - Shows when ConnectionMonitor reports `offline` (transition OR boot).
 *   - Retry: hides the banner, re-checks the monitor, and — when the
 *     monitor still says offline — probes GET /api/health/live (an
 *     unauthenticated read-only endpoint) for real server reachability.
 *     Online → banner stays hidden; still offline → banner reopens + a
 *     warning toast.
 *   - Dismiss (×): hides until the NEXT offline period (offline → online →
 *     offline) — never nags while staying offline.
 *   - Auto-hides the moment the monitor flips back online.
 *
 * The banner element + its copy are injected once into document.body
 * (static markup only — no user-controlled values, AGENTS.md §3.6). Its
 * styles live in src/shell/chrome/Footer.html next to the footer chrome
 * (the established include-pipeline style block — this module adds no
 * inline <style>). No window global is added — module-scope only
 * (AGENTS.md §4.1: no ad hoc window.* globals). Reuses the sanctioned
 * window.ConnectionMonitor bridge.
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

let _offBanner = null;        // injected banner element (created lazily)
let _offBannerVisible = false;
let _offDismissed = false;    // dismissed within the current offline period
let _offlineEpoch = 0;        // bumps on every online transition — guards stale async
let _offWired = false;
let _offMode = 'offline';     // 'offline' | 'db' — which notice the single banner shows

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

function _offHideBanner() {
  _offBannerVisible = false;
  if (_offBanner) {
    try { _offBanner.hidden = true; } catch (_) { /* already gone */ }
  }
}

function _offShowBanner() {
  if (_offDismissed) return; // dismissed this offline period — no nagging
  const el = _offApplyMode('offline');
  if (!el) return;
  _offBannerVisible = true;
  try { el.hidden = false; } catch (_) { /* best-effort */ }
}

// Create the banner element once and wire its Retry + dismiss controls.
// Static markup only — every dynamic label is set via textContent, never
// string interpolation into HTML (AGENTS.md §3.6 output-escaping rule).
function _offApplyMode(mode) {
  const el = _offEnsureBanner();
  if (!el) return null;
  _offMode = mode === 'db' ? 'db' : 'offline';
  try { el.setAttribute('data-state', _offMode); } catch (_) { /* best-effort */ }

  const iconEl = el.querySelector('.offline-mode-banner-icon');
  const titleEl = el.querySelector('.offline-mode-banner-title');
  const msgEl = el.querySelector('.offline-mode-banner-msg');
  const retryBtn = el.querySelector('.offline-mode-banner-retry');
  const dismissBtn = el.querySelector('.offline-mode-banner-dismiss');

  if (_offMode === 'db') {
    if (iconEl) iconEl.textContent = '\u21BB';
    if (titleEl) titleEl.textContent = _offT('shell.dbReconnect.title', 'Reconnecting to your data');
    if (msgEl) msgEl.textContent = _offT('shell.dbReconnect.msg',
      'The database is not answering right now. Your trip is safe — this notice clears as soon as the connection is back.');
    if (retryBtn) {
      const retryAria = _offT('shell.dbReconnect.retryAria', 'Check the database connection again');
      retryBtn.textContent = _offT('shell.dbReconnect.retry', '\u21BB Retry now');
      retryBtn.setAttribute('aria-label', retryAria);
      retryBtn.setAttribute('title', retryAria);
    }
    if (dismissBtn) {
      dismissBtn.hidden = true;
      dismissBtn.setAttribute('aria-hidden', 'true');
      dismissBtn.tabIndex = -1;
    }
  } else {
    if (iconEl) iconEl.textContent = '📡';
    if (titleEl) titleEl.textContent = _offT('shell.offline.title', "You're offline");
    if (msgEl) msgEl.textContent = _offT('shell.offline.bannerMsg',
      'Read-only offline mode — showing cached data and local drafts. Changes are saved on this device and upload when you reconnect.');
    if (retryBtn) {
      const retryLabel = _offT('shell.offline.retry', '↻ Retry');
      retryBtn.textContent = retryLabel;
      retryBtn.setAttribute('aria-label', retryLabel);
      retryBtn.removeAttribute('title');
    }
    if (dismissBtn) {
      dismissBtn.hidden = false;
      dismissBtn.removeAttribute('aria-hidden');
      dismissBtn.tabIndex = 0;
      dismissBtn.textContent = '✕';
      dismissBtn.setAttribute('aria-label', _offT('shell.offline.dismissAria', 'Dismiss offline notice'));
    }
  }
  return el;
}

function _offEnsureBanner() {
  if (_offBanner && _offBanner.isConnected) return _offBanner;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' ||
      !document.body || typeof document.body.appendChild !== 'function') {
    return null;
  }
  try {
    const el = document.createElement('div');
    el.id = 'offline-mode-banner';
    el.className = 'offline-mode-banner';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-atomic', 'true');
    el.hidden = true;
    el.innerHTML =
      '<div class="offline-mode-banner-inner">' +
        '<span class="offline-mode-banner-icon" aria-hidden="true">📡</span>' +
        '<div class="offline-mode-banner-copy">' +
          '<span class="offline-mode-banner-title"></span>' +
          '<span class="offline-mode-banner-msg"></span>' +
        '</div>' +
        '<div class="offline-mode-banner-actions">' +
          '<button type="button" class="offline-mode-banner-retry"></button>' +
          '<button type="button" class="offline-mode-banner-dismiss" aria-label=""></button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);

    const retryBtn = el.querySelector('.offline-mode-banner-retry');
    const dismissBtn = el.querySelector('.offline-mode-banner-dismiss');
    if (retryBtn) {
      retryBtn.addEventListener('click', function () {
        if (_offMode === 'db') _dbProbe();
        else _offRetry(_offlineEpoch);
      });
    }
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        if (_offMode === 'db') return; // DB notice clears only when DB is back
        _offDismissed = true;
        _offHideBanner();
      });
    }

    _offBanner = el;
    _offApplyMode(_offMode);
    return el;
  } catch (_) { return null; /* no DOM (test sandbox without body) */ }
}

// Retry path: hide, re-check the monitor, and when it still says offline
// probe the server so the button is honest (navigator.onLine can be true
// while the server is unreachable, and vice-versa during browser lag).
function _offRetry(epoch) {
  _offHideBanner();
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
      _offHideBanner();
    } else {
      _offDismissed = false; // a failed retry re-arms the banner (user asked)
      _offShowBanner();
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
    // When offline support is disabled, show the blocking modal instead
    // of the dismissible banner.
    var nm = window.NetworkMonitor;
    var mode = (nm && typeof nm.getMode === 'function') ? nm.getMode() : null;
    if (mode && mode.allowOfflineSupport === false) {
      if (typeof window.showOfflineBlockedModal === 'function') {
        try { window.showOfflineBlockedModal(); } catch (_) {}
      }
      return;
    }
    _offShowBanner();
  } else {
    _offlineEpoch += 1;
    _offDismissed = false; // new online period resets the dismiss latch
    _offHideBanner();
    // Dismiss the blocking modal when back online.
    if (typeof window.hideOfflineBlockedModal === 'function') {
      try { window.hideOfflineBlockedModal(); } catch (_) {}
    }
    // If DB was known down while we were offline, surface the DB notice now.
    if (_dbKnownDown) _dbShowBanner();
  }
}

// Boot the gate (idempotent): subscribe to the monitor + check the initial
// state so a page that loads while offline gets the banner immediately.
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
      // Check if offline support is disabled — show blocking modal.
      var nm = window.NetworkMonitor;
      var mode = (nm && typeof nm.getMode === 'function') ? nm.getMode() : null;
      if (mode && mode.allowOfflineSupport === false) {
        if (typeof window.showOfflineBlockedModal === 'function') {
          try { window.showOfflineBlockedModal(); } catch (_) {}
        }
      } else {
        _offShowBanner();
      }
    } else if (!snap && typeof navigator !== 'undefined' && navigator.onLine === false) {
      // No monitor (test sandbox / pre-boot): fall back to navigator.onLine.
      _offShowBanner();
    }
  } catch (_) { /* best-effort */ }
  return true;
}

// Wire at module load. The shell module block executes after the document
// is parsed and ConnectionMonitor has started (index-shell.html), so the
// banner can mount into document.body and the monitor bridge is available.
globalInitOfflineGate();

// ───────────────────────────────────────────────────────────────────────────
// RECONNECTING TO YOUR DATA — the DATABASE banner
//
// A different outage from the one above: the browser is online and the server
// answers, but MongoDB does not. Every authenticated request then gets a 503
// with `code: 'DATABASE_UNAVAILABLE'` (server/db-availability.mjs) and the page
// that was already open keeps its cached render — so the only way a user could
// learn what was happening was to trip over a failed write. The server-side
// page (databaseUnavailablePageHtml) only covers a full navigation.
//
// The fact is published by the same public probe the footer already reads:
// GET /api/health answers `{ ok, db, ready }` and does NOT 503 when the database
// is down (only a missing client bundle does). So this banner polls that one
// endpoint — 15s while healthy, 5s while down, so recovery is noticed quickly —
// and it FAILS OPEN: until a probe reports `db: false` (or a request comes back
// `DATABASE_UNAVAILABLE`), nothing is shown. A connection-level failure is the
// offline gate's state, not this one's.
//
// It has no dismiss control on purpose: the user asked for a banner WHILE the
// database is unavailable, so it clears itself on the first `db: true` instead
// of asking someone to acknowledge an outage that is still happening. Its one
// control re-probes now.
// ───────────────────────────────────────────────────────────────────────────

let _dbBanner = null;
let _dbVisible = false;
let _dbKnownDown = false;   // only a probe that said `db: false` sets this
let _dbTimer = null;
let _dbInFlight = false;
let _dbWired = false;

function _dbShowBanner() {
  // Browser-offline takes precedence (it's the more specific user action state).
  if (!_offIsOnline()) {
    _dbVisible = true; // remember DB is down; render will apply when back online
    return;
  }
  const el = _offApplyMode('db');
  if (!el) return;
  _dbVisible = true;
  _offBannerVisible = true;
  try { el.hidden = false; } catch (_) { /* best-effort */ }
}

function _dbHideBanner() {
  _dbVisible = false;
  // Only hide the shared banner when it's currently showing the DB notice.
  if (_offMode === 'db') {
    _offBannerVisible = false;
    if (_offBanner) {
      try { _offBanner.hidden = true; } catch (_) { /* already gone */ }
    }
  }
}

/** The probe's own answer: true/false when the body states it, null when it doesn't. */
function _dbReadAvailability(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.db === true) return true;
  if (body.db === false) return false;
  return null;
}

/** ONE read of /api/health, through the shared offline-aware GET when it exists. */
function _dbReadHealth() {
  const api = (typeof window !== 'undefined' && window.API) ? window.API : null;
  if (api && typeof api.apiGet === 'function') {
    return api.apiGet('/api/health', { credentials: 'same-origin' });
  }
  if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
  return fetch('/api/health', { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) {
      // A 503 here is the client-bundle check, not the database; its body still
      // carries `db`, so read it when the response parses, and answer "unknown"
      // otherwise.
      return (r && typeof r.json === 'function' && (r.ok || r.status === 503)) ? r.json() : null;
    });
}

function _dbApply(available) {
  const down = available === false;
  const changed = down !== _dbKnownDown;
  _dbKnownDown = down;
  if (down) _dbShowBanner();
  else if (changed || _dbVisible) _dbHideBanner();
}

function _dbProbe() {
  if (_dbInFlight) return;
  _dbInFlight = true;
  Promise.resolve()
    .then(_dbReadHealth)
    .then(function (body) {
      const next = _dbReadAvailability(body);
      if (next !== null) _dbApply(next);
    })
    .catch(function (err) {
      // The one API answer that names this outage: a guarded route said the
      // database is gone. A connection-level failure is NOT this banner's
      // state — OfflineGate owns "the server cannot be reached".
      if (err && (err.code === 'DATABASE_UNAVAILABLE' || err.code === 'DB_UNAVAILABLE')) {
        _dbApply(false);
      }
    })
    .then(function () {
      _dbInFlight = false;
      _dbSchedule();
    });
}

// 15s while healthy (the outage is not urgent until it happens), 5s while down
// (recovery should clear the banner promptly). One timer, always replaced.
function _dbSchedule() {
  if (_dbTimer) { clearTimeout(_dbTimer); _dbTimer = null; }
  if (typeof setTimeout !== 'function') return;
  const delay = _dbKnownDown ? 5000 : 15000;
  _dbTimer = setTimeout(function () {
    _dbTimer = null;
    _dbProbe();
  }, delay);
  // Node test harnesses must not be kept alive by this poll.
  try { if (_dbTimer && typeof _dbTimer.unref === 'function') _dbTimer.unref(); } catch (_) { /* browser */ }
}

function globalInitDbReconnectBanner() {
  if (_dbWired) return true;
  _dbWired = true;
  // A reconnect is the one moment worth an immediate probe: the outage may
  // already be over, and waiting up to 15s would keep a stale notice up.
  try {
    if (typeof window !== 'undefined' && window.ConnectionMonitor && typeof window.ConnectionMonitor.onChange === 'function') {
      window.ConnectionMonitor.onChange(function (snap) {
        if (!snap || snap.status !== 'offline') _dbProbe();
      });
    }
  } catch (_) { /* best-effort */ }
  _dbProbe();
  return true;
}

globalInitDbReconnectBanner();
