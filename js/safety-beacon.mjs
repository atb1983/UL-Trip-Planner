/**
 * js/safety-beacon.mjs — Live location sharing / safety beacon client (PR-TF.18).
 * =========================================================================
 * Owner side: create an ephemeral share (72h), copy the link, push live
 * geolocation updates while active, stop anytime. Viewer side: opening a
 * share link (?beacon=<token>) boots a read-only live-location card that
 * polls the public status endpoint — no account required (that's the point
 * of a safety beacon for a trip).
 *
 * Privacy notes (see the full review in the trail-features audit doc):
 *   - The link carries a 256-bit random token; anyone with it can see the
 *     location until expiry or Stop. Share only with people you trust.
 *   - The viewer sees the label you typed + last known coordinates. Pick a
 *     generic label (trip name, not your full name) to control identity.
 *   - Location precision is as-reported by the browser (GPS); the share
 *     auto-expires after 72h and Stop deletes it immediately.
 *
 * API transport goes through the canonical `window.API.apiRequest` bridge
 * (CSRF headers, session-invalidation detection, offline-aware fetch) with
 * a guarded raw-fetch fallback so the module also works standalone.
 * Exposed as ESM named exports AND `window.SafetyBeacon`.
 */

'use strict';

var POLL_MS = 10 * 1000;        // viewer polling interval
var PUSH_MS = 30 * 1000;        // owner live-push interval
var MIN_DELTA_M = 20;           // push when moved ≥20 m since last push

// ── Pure helpers (unit-tested) ────────────────────────────────────────

/** Extract the beacon token from a URL (?beacon=<token>). Returns '' when absent. */
function tokenFromUrl(href) {
  if (!href) return '';
  try {
    var u = new URL(href, typeof location !== 'undefined' ? location.href : undefined);
    return String(u.searchParams.get('beacon') || '').trim();
  } catch (_) {
    return '';
  }
}

/** Absolute share URL for a token on the current origin. */
function beaconUrlFor(token, baseUrl) {
  var base = baseUrl != null ? String(baseUrl) : (typeof location !== 'undefined' ? location.origin : '');
  base = base.replace(/\/+$/, '');
  return base + '/?beacon=' + encodeURIComponent(String(token));
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Human countdown like "2d 3h left". */
function formatExpiry(expiresAtIso, now) {
  if (!expiresAtIso) return '';
  var t = new Date(expiresAtIso).getTime();
  if (isNaN(t)) return '';
  var diff = t - (now || Date.now());
  if (diff <= 0) return 'expired';
  var mins = Math.floor(diff / 60000);
  if (mins < 60) return mins <= 1 ? 'expires in ~1 min' : 'expires in ' + mins + ' min';
  var hours = Math.floor(mins / 60);
  if (hours < 24) return 'expires in ' + hours + 'h';
  var days = Math.floor(hours / 24);
  var rem = hours % 24;
  return rem > 0 ? 'expires in ' + days + 'd ' + rem + 'h' : 'expires in ' + days + 'd';
}

/** Relative "updated X ago" label for a timestamp. */
function formatUpdatedAt(iso, now) {
  if (!iso) return 'no location yet';
  var t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  var diff = (now || Date.now()) - t;
  if (diff < 0) diff = 0;
  var s = Math.floor(diff / 1000);
  if (s < 60) return 'updated just now';
  var m = Math.floor(s / 60);
  if (m < 60) return 'updated ' + m + ' min ago';
  var h = Math.floor(m / 60);
  return 'updated ' + h + 'h ' + (m % 60) + 'm ago';
}

/**
 * Viewer card HTML (fully escaped; location values are numbers formatted
 * locally). Renders the live status overlay the share link opens.
 */
function renderViewerCard(status, opts) {
  opts = opts || {};
  var label = status && status.label ? String(status.label) : 'Live location';
  var expiry = (status && status.expiresAt) ? formatExpiry(status.expiresAt, opts.now) : '';
  var _t = function (k, fb) { return (typeof window !== 'undefined' && window.globalT ? window.globalT(k, fb) : fb) || fb; };
  var updated = (status && status.lastUpdateAt) ? formatUpdatedAt(status.lastUpdateAt, opts.now) : _t('safety.beacon.noLocationYet', 'no location yet');
  var loc = status && status.lastLocation ? status.lastLocation : null;
  var coordsHtml;
  if (loc && typeof loc.lat === 'number' && typeof loc.lon === 'number') {
    var latTxt = loc.lat.toFixed(5);
    var lonTxt = loc.lon.toFixed(5);
    var mapsUrl = 'https://www.google.com/maps?q=' + loc.lat + ',' + loc.lon;
    coordsHtml = '<div class="sb-coords">'
      + '<span class="sb-coord">' + latTxt + ', ' + lonTxt + '</span>'
      + (typeof loc.accuracy === 'number' ? '<span class="sb-acc">±' + Math.round(loc.accuracy) + ' m</span>' : '')
      + '<a class="sb-maps" href="' + _esc(mapsUrl) + '" target="_blank" rel="noopener noreferrer">' + _esc(_t('safety.beacon.openInMaps', 'Open in maps ↗')) + '</a>'
      + '</div>';
  } else {
    coordsHtml = '<div class="sb-coords sb-pending">' + _esc(_t('safety.beacon.waiting', 'Waiting for the first location update…')) + '</div>';
  }
  return '<div class="sb-viewer" role="dialog" aria-label="' + _esc(_t('safety.beacon.liveLocation', 'Live location')) + '">'
    + '<div class="sb-hdr">📡 <span class="sb-label">' + _esc(label) + '</span></div>'
    + coordsHtml
    + '<div class="sb-meta">' + _esc(updated) + ' · ' + _esc(expiry) + '</div>'
    + '</div>';
}

// ── API transport ─────────────────────────────────────────────────────

function _api() {
  if (typeof window !== 'undefined' && window.API && typeof window.API.apiRequest === 'function') {
    return window.API.apiRequest;
  }
  return null;
}

async function _request(endpoint, method, data) {
  var api = _api();
  if (api) {
    var res = await api(endpoint, method, data);
    if (res && res.error) {
      throw new Error(res.error);
    }
    return res;
  }
  // Standalone fallback (no window.API bridge) — same contract, no CSRF
  // handling beyond the standard header (browser session cookie covers it).
  var headers = { 'Content-Type': 'application/json' };
  if (method !== 'GET' && typeof document !== 'undefined') {
    try {
      var csrf = await fetch('/api/auth/csrf', { credentials: 'same-origin' }).then(function (r) { return r.json(); });
      if (csrf && csrf.token) headers['X-CSRF-Token'] = csrf.token;
    } catch (_) { /* best-effort */ }
  }
  var resp = await fetch('/api/location-shares' + endpoint, {
    method: method,
    headers: headers,
    credentials: 'same-origin',
    body: data ? JSON.stringify(data) : undefined,
  });
  var body = null;
  try { body = await resp.json(); } catch (_) { /* non-JSON */ }
  if (!resp.ok) {
    throw new Error((body && body.error) || ('HTTP ' + resp.status));
  }
  return body;
}

/** Owner: create a share. Returns { token, url, expiresAt }. */
function createShare(label) {
  return _request('/', 'POST', { label: label || '' });
}

/** Owner: stop a share (deletes it server-side). */
function stopShare(token) {
  return _request('/' + encodeURIComponent(token), 'DELETE');
}

/** Public viewer: fetch live status (no auth). */
function fetchStatus(token) {
  return _request('/' + encodeURIComponent(token), 'GET');
}

/** Owner: push the current location. */
function updateLocation(token, location) {
  return _request('/' + encodeURIComponent(token) + '/location', 'POST', location);
}

/**
 * Owner live watch: geolocation watch + periodic push (every PUSH_MS, or on
 * movement ≥ MIN_DELTA_M since the last push). onState('started'|'stopped'|
 * 'error'|'pushed', payload). Returns { stop() }.
 */
function startLiveWatch(token, opts) {
  opts = opts || {};
  var pushMs = opts.pushMs || PUSH_MS;
  var minDeltaM = opts.minDeltaM != null ? opts.minDeltaM : MIN_DELTA_M;
  var onState = typeof opts.onState === 'function' ? opts.onState : function () {};
  var geo = (typeof navigator !== 'undefined' && navigator.geolocation) ? navigator.geolocation : null;
  var stopped = false;
  var watchId = null;
  var timer = null;
  var last = null; // { lat, lon, pushedLat, pushedLon }

  function distM(a, b) {
    if (!a || !b) return Infinity;
    var R = 6371000;
    var dLat = (b.lat - a.lat) * Math.PI / 180;
    var dLon = (b.lon - a.lon) * Math.PI / 180;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }

  async function pushIfDue() {
    if (stopped || !last) return;
    var moved = distM({ lat: last.pushedLat, lon: last.pushedLon }, { lat: last.lat, lon: last.lon });
    if (last.pushedLat == null || moved >= minDeltaM) {
      try {
        await updateLocation(token, { lat: last.lat, lon: last.lon, accuracy: last.accuracy });
        last.pushedLat = last.lat;
        last.pushedLon = last.lon;
        onState('pushed', { at: new Date().toISOString() });
      } catch (err) {
        onState('error', { message: err && err.message ? err.message : String(err) });
      }
    }
  }

  var gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
  var unsub = null;
  if (gpsApi && typeof gpsApi.subscribe === 'function') {
    unsub = gpsApi.subscribe(function (snap) {
      if (!snap || !Number.isFinite(snap.lat) || !Number.isFinite(snap.lon)) return;
      if (snap.status !== 'connected') return;
      last = {
        lat: snap.lat,
        lon: snap.lon,
        accuracy: snap.accuracyM != null ? Math.round(snap.accuracyM) : null,
      };
      pushIfDue();
    });
    try { if (typeof gpsApi.start === 'function') gpsApi.start(); } catch (_) {}
  } else if (geo) {
    watchId = geo.watchPosition(
      function (pos) {
        last = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy != null ? Math.round(pos.coords.accuracy) : null,
        };
        pushIfDue();
      },
      function (err) {
        onState('error', { message: 'GPS error: ' + (err && err.message ? err.message : 'unavailable') });
      },
      { enableHighAccuracy: true, maximumAge: 10 * 1000, timeout: 30 * 1000 }
    );
  } else {
    onState('error', { message: 'Geolocation is not available in this browser.' });
  }

  timer = setInterval(pushIfDue, pushMs);

  onState('started', { watchId: watchId });

  return {
    stop: function () {
      stopped = true;
      if (typeof unsub === 'function') { try { unsub(); } catch (_) {} }
      if (geo && watchId != null) geo.clearWatch(watchId);
      if (timer) clearInterval(timer);
      onState('stopped', {});
    },
  };
}

// ── Styles (injected once; standalone so the overlay works on any page) ─
var _cssInjected = false;
var SB_CSS = ''
  + '.sb-dialog-overlay{position:fixed;inset:0;z-index:100000;background:rgba(2,6,17,0.66);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(4px);}'
  + '.sb-dialog{background:#0d1526;border:1px solid rgba(148,163,184,0.25);border-radius:16px;max-width:400px;width:100%;box-shadow:0 24px 60px rgba(0,0,0,0.6);overflow:hidden;font-family:Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.sb-dialog-hdr{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid rgba(148,163,184,0.15);font-weight:800;font-size:13px;}'
  + '.sb-dialog-close{background:transparent;border:none;color:var(--text-secondary,#94a3b8);font-size:14px;cursor:pointer;width:32px;height:32px;border-radius:8px;}'
  + '.sb-dialog-close:hover{background:rgba(255,255,255,0.08);color:#fff;}'
  + '.sb-dialog-body{padding:16px;display:flex;flex-direction:column;gap:12px;font-size:12.5px;}'
  + '.sb-lbl{font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);display:block;margin-bottom:4px;}'
  + '.sb-input{width:100%;box-sizing:border-box;background:rgba(0,0,0,0.4);border:1px solid rgba(148,163,184,0.3);border-radius:10px;color:#f8fafc;font:inherit;padding:9px 12px;}'
  + '.sb-input:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  + '.sb-btn{font:inherit;font-weight:800;cursor:pointer;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:rgba(255,255,255,0.06);color:#f8fafc;padding:9px 14px;min-height:40px;}'
  + '.sb-btn:hover{background:rgba(255,255,255,0.12);}'
  + '.sb-btn:disabled{opacity:0.5;cursor:default;}'
  + '.sb-btn-primary{background:var(--accent,#06b6d4);border-color:transparent;color:#031018;width:100%;}'
  + '.sb-btn-danger{background:rgba(239,68,68,0.14);border-color:rgba(248,113,113,0.45);color:#fecaca;width:100%;}'
  + '.sb-note{font-size:11px;line-height:1.5;color:var(--text-tertiary,#64748b);margin:2px 0 0;}'
  + '.sb-link-row{display:flex;gap:8px;}'
  + '.sb-link-row .sb-input{flex:1;font-family:var(--font-mono,monospace);font-size:11px;}'
  + '.sb-status{font-size:11.5px;color:var(--text-secondary,#94a3b8);min-height:16px;}'
  + '.sb-actions{margin-top:4px;}'
  + '.sb-viewer{background:#0d1526;border:1px solid rgba(148,163,184,0.25);border-radius:14px;padding:12px 14px;box-shadow:0 16px 44px rgba(0,0,0,0.55);font-family:Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;gap:6px;}'
  + '.sb-hdr{font-weight:800;font-size:12.5px;}'
  + '.sb-label{color:#7dd3fc;}'
  + '.sb-coords{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;}'
  + '.sb-coord{font-family:var(--font-mono,monospace);font-weight:800;}'
  + '.sb-acc{font-size:10.5px;color:var(--text-tertiary,#64748b);}'
  + '.sb-maps{font-size:11px;font-weight:700;color:#6ee7b7;text-decoration:none;margin-left:auto;}'
  + '.sb-maps:hover{text-decoration:underline;}'
  + '.sb-pending{color:var(--text-tertiary,#64748b);}'
  + '.sb-meta{font-size:10.5px;color:var(--text-tertiary,#64748b);}'
  + '@media (prefers-reduced-motion:reduce){.sb-dialog-overlay{transition:none!important;}}';

function _ensureCss() {
  if (_cssInjected || typeof document === 'undefined') return;
  try {
    if (document.getElementById('sb-css')) { _cssInjected = true; return; }
    var style = document.createElement('style');
    style.id = 'sb-css';
    style.textContent = SB_CSS;
    (document.head || document.documentElement).appendChild(style);
    _cssInjected = true;
  } catch (_) { /* best-effort */ }
}

// ── Owner dialog (self-contained overlay, CommandPalette-style) ──────
var _beaconOverlay = null;
var _beaconLive = null; // active startLiveWatch handle
var _beaconToken = null;

function _label(opts, key, fallback) {
  return (opts && opts.labels && opts.labels[key]) || fallback;
}

/**
 * Open the owner-side safety-beacon dialog: create a share, copy the link,
 * toggle live location pushing, stop anytime. Self-contained fixed overlay
 * (same pattern as the command palette); Escape / backdrop / ✕ close it and
 * always stop the live watch so no GPS listeners leak.
 */
function openBeaconDialog(opts) {
  opts = opts || {};
  if (typeof document === 'undefined') return null;
  _ensureCss();
  if (_beaconOverlay) { _beaconOverlay.remove(); _beaconOverlay = null; }
  _stopLive();
  _beaconToken = null;

  var overlay = document.createElement('div');
  overlay.className = 'sb-dialog-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', _label(opts, 'title', 'Share live location'));
  overlay.innerHTML =
    '<div class="sb-dialog">'
    + '<div class="sb-dialog-hdr"><span class="sb-dialog-title">📡 ' + _esc(_label(opts, 'title', 'Share live location')) + '</span>'
    + '<button type="button" class="sb-dialog-close" aria-label="' + _esc(_label(opts, 'close', 'Close')) + '">✕</button></div>'
    + '<div class="sb-dialog-body">'
    + '  <div class="sb-idle" id="sb-idle">'
    + '    <label class="sb-lbl" for="sb-label-input">' + _esc(_label(opts, 'labelPrompt', 'Label (what your contact sees, e.g. trip name)')) + '</label>'
    + '    <input type="text" id="sb-label-input" class="sb-input" maxlength="60" placeholder="' + _esc(_label(opts, 'labelPlaceholder', 'e.g. Sierra Loop')) + '" />'
    + '    <button type="button" class="sb-btn sb-btn-primary" id="sb-start">' + _esc(_label(opts, 'start', 'Start sharing')) + '</button>'
    + '    <p class="sb-note">' + _esc(_label(opts, 'privacyNote', 'Anyone with the link can see your live location until you stop or it expires (72h). Share it only with people you trust.')) + '</p>'
    + '  </div>'
    + '  <div class="sb-active" id="sb-active" hidden>'
    + '    <div class="sb-row"><label class="sb-lbl" for="sb-link">' + _esc(_label(opts, 'linkPrompt', 'Share link')) + '</label></div>'
    + '    <div class="sb-link-row">'
    + '      <input type="text" id="sb-link" class="sb-input" readonly value="" />'
    + '      <button type="button" class="sb-btn" id="sb-copy">📋 ' + _esc(_label(opts, 'copy', 'Copy')) + '</button>'
    + '    </div>'
    + '    <div class="sb-status" id="sb-status">' + _esc(_label(opts, 'starting', 'Starting live sharing…')) + '</div>'
    + '    <div class="sb-actions">'
    + '      <button type="button" class="sb-btn sb-btn-danger" id="sb-stop">' + _esc(_label(opts, 'stop', 'Stop sharing')) + '</button>'
    + '    </div>'
    + '  </div>'
    + '</div>'
    + '</div>';

  function toast(msg, kind) {
    if (opts.onToast) { opts.onToast(msg, kind); return; }
    if (typeof window !== 'undefined' && window.globalShowToast) {
      window.globalShowToast(msg, kind || 'info');
    }
  }

  function close() {
    _stopLive();
    _beaconToken = null;
    if (_beaconOverlay) { _beaconOverlay.remove(); _beaconOverlay = null; }
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', onKey);
    }
  }

  function _stopLive() {
    if (_beaconLive) { try { _beaconLive.stop(); } catch (_) { /* noop */ } _beaconLive = null; }
  }

  function onKey(e) {
    if (e && e.key === 'Escape') close();
  }

  overlay.addEventListener('click', function (e) {
    if (e.target === overlay) close(); // backdrop click
  });
  overlay.querySelector('.sb-dialog-close').addEventListener('click', close);
  overlay.querySelector('#sb-start').addEventListener('click', function () {
    var labelInput = overlay.querySelector('#sb-label-input');
    var label = labelInput ? labelInput.value : '';
    var startBtn = overlay.querySelector('#sb-start');
    if (startBtn) { startBtn.disabled = true; startBtn.textContent = _label(opts, 'creating', 'Creating…'); }
    createShare(label)
      .then(function (share) {
        _beaconToken = share.token;
        var idle = overlay.querySelector('#sb-idle');
        var active = overlay.querySelector('#sb-active');
        if (idle) idle.hidden = true;
        if (active) { active.hidden = false; }
        var linkEl = overlay.querySelector('#sb-link');
        if (linkEl) linkEl.value = share.url || beaconUrlFor(share.token);
        if (startBtn) startBtn.disabled = false;
        updateStatus(_label(opts, 'waitingForGps', 'Waiting for GPS fix…'));
        _beaconLive = startLiveWatch(share.token, {
          onState: function (name, payload) {
            if (name === 'pushed') {
              updateStatus(_label(opts, 'liveNow', '📡 Live — last update just now'));
            } else if (name === 'error') {
              updateStatus((_label(opts, 'gpsError', 'GPS issue')) + ' — ' + (payload && payload.message ? payload.message : ''));
            }
          },
        });
      })
      .catch(function (err) {
        if (startBtn) startBtn.disabled = false;
        toast(_label(opts, 'createFailed', 'Could not start sharing') + ' — ' + (err && err.message ? err.message : ''), 'error');
      });
  });
  overlay.querySelector('#sb-copy').addEventListener('click', function () {
    var linkEl = overlay.querySelector('#sb-link');
    if (!linkEl) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(linkEl.value).then(function () {
        toast(_label(opts, 'copied', 'Share link copied'), 'success');
      });
    } else {
      linkEl.select();
      document.execCommand('copy');
      toast(_label(opts, 'copied', 'Share link copied'), 'success');
    }
  });
  overlay.querySelector('#sb-stop').addEventListener('click', function () {
    var token = _beaconToken;
    _stopLive();
    var statusEl = overlay.querySelector('#sb-status');
    if (statusEl) statusEl.textContent = _label(opts, 'stopping', 'Stopping…');
    (token ? stopShare(token) : Promise.resolve({ ok: true }))
      .then(function () {
        _beaconToken = null;
        close();
        toast(_label(opts, 'stopped', 'Location sharing stopped'), 'info');
      })
      .catch(function (err) {
        if (statusEl) statusEl.textContent = _label(opts, 'stopFailed', 'Could not stop sharing') + ' — ' + (err && err.message ? err.message : '');
      });
  });

  function updateStatus(text) {
    var el = overlay.querySelector('#sb-status');
    if (el) el.textContent = text;
  }

  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  var first = overlay.querySelector('#sb-label-input');
  if (first) { try { first.focus(); } catch (_) { /* noop */ } }
  return { close: close };
}

// ── Viewer auto-boot: opening a ?beacon= link ─────────────────────────
var _viewerStarted = false;

function bootViewerIfNeeded(opts) {
  if (_viewerStarted) return false;
  var token = tokenFromUrl(typeof location !== 'undefined' ? location.href : '');
  if (!token) return false;
  _ensureCss();
  _viewerStarted = true;
  var el = document.createElement('div');
  el.id = 'sb-viewer-root';
  el.style.cssText = 'position:fixed;z-index:100000;top:16px;right:16px;max-width:320px;';
  document.body.appendChild(el);
  var poll = function () {
    fetchStatus(token)
      .then(function (status) {
        el.innerHTML = renderViewerCard(status, { now: Date.now() });
      })
      .catch(function () {
        el.innerHTML = renderViewerCard({ label: 'Live location', lastLocation: null }, { now: Date.now() });
      });
  };
  poll();
  if (opts && opts.pollMs != null) {
    setInterval(poll, opts.pollMs);
  } else {
    setInterval(poll, POLL_MS);
  }
  return true;
}

var SafetyBeacon = {
  POLL_MS: POLL_MS,
  PUSH_MS: PUSH_MS,
  tokenFromUrl: tokenFromUrl,
  beaconUrlFor: beaconUrlFor,
  formatExpiry: formatExpiry,
  formatUpdatedAt: formatUpdatedAt,
  renderViewerCard: renderViewerCard,
  createShare: createShare,
  stopShare: stopShare,
  fetchStatus: fetchStatus,
  updateLocation: updateLocation,
  startLiveWatch: startLiveWatch,
  openBeaconDialog: openBeaconDialog,
  bootViewerIfNeeded: bootViewerIfNeeded,
};

if (typeof window !== 'undefined') {
  window.SafetyBeacon = SafetyBeacon;
  // Viewer boot: a share link opens the app with ?beacon=<token>. Runs once
  // after the DOM is ready (self-mounting, like the command palette).
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', function () {
      try { bootViewerIfNeeded(); } catch (_) { /* best-effort */ }
    });
  } else if (typeof document !== 'undefined' && document.readyState === 'loading') {
    // Very early script — poll briefly for the DOM.
    var _tries = 0;
    var _bootTimer = setInterval(function () {
      _tries++;
      if (document.body) {
        clearInterval(_bootTimer);
        try { bootViewerIfNeeded(); } catch (_) { /* best-effort */ }
      } else if (_tries > 50) {
        clearInterval(_bootTimer);
      }
    }, 100);
  }
}

export {
  SafetyBeacon,
  tokenFromUrl,
  beaconUrlFor,
  formatExpiry,
  formatUpdatedAt,
  renderViewerCard,
  createShare,
  stopShare,
  fetchStatus,
  updateLocation,
  startLiveWatch,
  openBeaconDialog,
  bootViewerIfNeeded,
};
