/**
 * ChromeMounts.mjs — P1.2 PR-N — Topbar + Footer mount functions.
 * ================================================================
 *
 * Registers the topbar + footer chrome with the shell registry. Each
 * mount function:
 *   1. Sets the slot's innerHTML to its chrome markup (string template
 *      so the DOM is greppable + testable).
 *   2. Populates mode-dependent content via globalShellMode.label().
 *   3. Subscribes to mode changes so the chrome re-renders when the
 *      mode flips via `globalShellMode.set()`.
 *
 * The DOM construction is intentionally inline (string templates) so
 * the chrome is testable + greppable. Future chrome (rail, inspector
 * panel header) follows the same pattern. The DOM strings are scoped
 * to `#shell-topbar` / `#shell-footer` via the styles in Topbar.html +
 * Footer.html.
 *
 * NO `import` statements — references to globalShellRegistry +
 * globalShellMode go via `window.*` because the GAS include pipeline
 * inlines this module into a single `<script type="module">` block in
 * src/views/index-shell.html. Module imports survive the include as
 * literal `import` statements that the browser tries to resolve
 * relative to public/index.html, returning text/html from the Express
 * SPA fallback (P1.1 dev-mode fix).
 *
 * Tests: src/shell/shell.tests.js (groups 14–16)
 */

/**
 * D.1 PR-N — Compute sunrise/sunset from lat/lon using the NOAA
 * solar declination algorithm. Self-contained, no API needed.
 * Returns { sunrise: 'HH:MM AM', sunset: 'HH:MM PM' } or nulls
 * for polar edge cases.
 */
function _computeSunTimes(lat, lon) {
  try {
    var now = new Date();
    var rad = Math.PI / 180;
    var start = new Date(now.getFullYear(), 0, 0);
    var dayOfYear = Math.floor((now - start) / 86400000);
    // Solar declination
    var decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
    var latRad = lat * rad;
    var declRad = decl * rad;
    var cosHA = -Math.tan(latRad) * Math.tan(declRad);
    if (cosHA < -1) return { sunrise: null, sunset: null, polarDay: true };
    if (cosHA > 1)  return { sunrise: null, sunset: null, polarNight: true };
    var ha = Math.acos(cosHA) / rad; // degrees
    var haHours = ha / 15;
    var tzOffset = -now.getTimezoneOffset() / 60;
    var sunriseH = 12 - haHours + (tzOffset - lon / 15);
    var sunsetH  = 12 + haHours + (tzOffset - lon / 15);
    function fmt(h) {
      if (h < 0) h += 24;
      if (h >= 24) h -= 24;
      var hrs = Math.floor(h);
      var mins = Math.floor((h - hrs) * 60);
      var ampm = hrs >= 12 ? 'PM' : 'AM';
      var h12 = hrs % 12 || 12;
      return h12 + ':' + (mins < 10 ? '0' : '') + mins + ' ' + ampm;
    }
    return { sunrise: fmt(sunriseH), sunset: fmt(sunsetH) };
  } catch (_) { return { sunrise: null, sunset: null }; }
}

/**
 * D.1 + D.2 PR-N — Refresh topbar weather + user data.
 * Called by other modules when weather data or auth state changes.
 * All parameters optional — only updates what's provided.
 */
function globalRefreshTopbarData(cfg) {
  if (!cfg) return;
  try {
    if (cfg.temperature != null) {
      var tempEl = document.querySelector('#topbar-temp span:last-child');
      if (tempEl) tempEl.textContent = cfg.temperature;
    }
    if (cfg.syncTime != null) {
      window.__topbarLastSync = cfg.syncTime;
    }
    // Refresh the relative sync label from persisted or in-memory timestamp.
    var syncSpan = document.querySelector('#topbar-sync span:last-child');
    if (syncSpan) {
      var lastSync = window.__topbarLastSync || 0;
      // Persist to localStorage so returning users see a real value
      if (lastSync) {
        try { localStorage.setItem('td_last_weather_sync', String(lastSync)); } catch (_) {}
      } else {
        // Read persisted sync time on first call
        try { lastSync = parseInt(localStorage.getItem('td_last_weather_sync') || '0', 10) || 0; } catch (_) {}
      }
      if (lastSync) {
        var ago = Math.round((Date.now() - lastSync) / 1000);
        if (ago < 60) syncSpan.textContent = 'just now';
        else if (ago < 3600) syncSpan.textContent = Math.round(ago / 60) + 'm ago';
        else if (ago < 86400) syncSpan.textContent = Math.round(ago / 3600) + 'h ago';
        else syncSpan.textContent = Math.round(ago / 86400) + 'd ago';
      }
    }
    // Refresh user from auth
    if (cfg.user) {
      var avatar = document.querySelector('.topbar-user-avatar');
      var name = document.querySelector('.topbar-user-name');
      if (avatar && cfg.user.initial) avatar.textContent = cfg.user.initial;
      if (name && cfg.user.name) name.textContent = cfg.user.name;
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Topbar mount: brand on the left, mode badge in the center, status
 * dot on the right. All three zones are read-only (no interactive
 * elements) — the 28px chrome strip has no room for 44×44px touch
 * targets per AGENTS.md §6.2 / WCAG 2.5.5.
 */
function globalMountTopbar(container) {
  if (!container) return;
  container.innerHTML = `
    <div class="topbar-inner">
      <div class="topbar-left">
        <span class="topbar-brand">
          <span class="topbar-brand-icon" aria-hidden="true">🏔️</span>
          <span class="topbar-brand-text">TRIP DIALED</span>
        </span>
      </div>
      <span id="topbar-mode-badge" class="topbar-mode-badge" role="status" aria-live="polite" aria-atomic="true"></span>
      <div class="topbar-right">
        <span class="topbar-status-dot" role="status" aria-live="polite" aria-atomic="true">
          <span class="topbar-status-dot-led" aria-hidden="true"></span>
          <span class="topbar-status-dot-label">ONLINE</span>
        </span>
        <span class="topbar-context-chip" id="topbar-sunrise" title="Sunrise time">
          <span aria-hidden="true">☀️</span> <span data-i18n="shell.topbar.sunrise">--:--</span>
        </span>
        <span class="topbar-context-chip" id="topbar-sunset" title="Sunset time">
          <span aria-hidden="true">🌅</span> <span data-i18n="shell.topbar.sunset">--:--</span>
        </span>
        <span class="topbar-context-chip" id="topbar-temp" title="Temperature">
          <span aria-hidden="true">🌡️</span> <span data-i18n="shell.topbar.temp">—°</span>
        </span>
        <span class="topbar-context-chip" id="topbar-location" title="Current location">
          <span aria-hidden="true">📍</span> <span data-i18n="shell.topbar.location">Location</span>
        </span>
        <span class="topbar-sync" id="topbar-sync" title="Last sync">
          <span data-i18n="shell.topbar.synced">synced</span> <span data-i18n="shell.topbar.justNow">just now</span>
        </span>
        <span class="topbar-user-pill" id="topbar-user" title="User profile">
          <span class="topbar-user-avatar" aria-hidden="true">?</span>
          <span class="topbar-user-name" data-i18n="shell.topbar.guest">Guest</span>
        </span>
      </div>
    </div>
  `;
  const badge = container.querySelector('#topbar-mode-badge');
  if (!badge) return;
  const render = (mode) => {
    if (typeof window === 'undefined' || !window.globalShellMode) return;
    badge.textContent = window.globalShellMode.label(mode);
    badge.dataset.mode = mode;
  };
  const initial = (window.globalShellMode && window.globalShellMode.currentMode) || 'dashboard';
  render(initial);
  if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
    window.globalShellMode.onChange(render);
  }

  // --- D.1 PR-N: Populate topbar data from real sources ---
  // Sunrise + sunset: compute from lat/lon using NOAA solar calculator.
  // Temperature + synced: populated when weather data becomes available
  // via globalRefreshTopbarData().
  try {
    let lat = null, lon = null;
    try {
      const locRaw = window.localStorage && window.localStorage.getItem('td_home_location');
      if (locRaw) {
        const loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number') { lat = loc.lat; lon = loc.lon; }
      }
    } catch (_) { /* best-effort */ }
    if (lat != null && lon != null) {
      const times = _computeSunTimes(lat, lon);
      const sunEl = container.querySelector('#topbar-sunrise');
      const setEl = container.querySelector('#topbar-sunset');
      if (sunEl && times.sunrise) {
        const span = sunEl.querySelector('span:last-child');
        if (span) span.textContent = times.sunrise;
      }
      if (setEl && times.sunset) {
        const span = setEl.querySelector('span:last-child');
        if (span) span.textContent = times.sunset;
      }
    }
  } catch (_) { /* swallow */ }
  try {
    const locEl = container.querySelector('#topbar-location');
    if (locEl) {
      const span = locEl.querySelector('span:last-child');
      if (span) {
        let loc = 'Location';
        try {
          const raw = window.localStorage && window.localStorage.getItem('td_home_location');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.city) loc = parsed.city + ', ' + (parsed.region || '');
          }
        } catch (_) { /* best-effort */ }
        span.textContent = loc;
      }
    }
  } catch (_) { /* swallow */ }
  try {
    const syncEl = container.querySelector('#topbar-sync');
    if (syncEl) {
      const span = syncEl.querySelector('span:last-child');
      if (span) span.textContent = 'just now';
    }
  } catch (_) { /* swallow */ }
  // D.2 PR-N: User avatar — try window.currentUser (auth system) first,
  // then localStorage.td_user_profile, then "Guest".
  try {
    const userEl = container.querySelector('#topbar-user');
    if (userEl) {
      const avatar = userEl.querySelector('.topbar-user-avatar');
      const name = userEl.querySelector('.topbar-user-name');
      let displayName = 'Guest';
      let initial = '?';
      // Priority 1: window.currentUser (set by auth system)
      try {
        const cu = window.currentUser;
        if (cu && (cu.displayName || cu.email)) {
          displayName = cu.displayName || cu.email.split('@')[0] || 'User';
          initial = (cu.displayName || cu.email || 'U').charAt(0).toUpperCase();
        } else {
          // Priority 2: localStorage fallback
          const raw = window.localStorage && window.localStorage.getItem('td_user_profile');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.name) {
              displayName = parsed.name;
              initial = String(parsed.name).charAt(0).toUpperCase();
            }
          }
        }
      } catch (_) { /* best-effort */ }
      if (avatar) avatar.textContent = initial;
      if (name) name.textContent = displayName;
    }
  } catch (_) { /* swallow */ }
}

/**
 * Footer mount: mode pulse on the left, mode-aware shortcuts in the
 * center, build version on the right. Shortcuts mirror the mockups:
 *   - Dashboard: ⌘N New Trip · ⌘D Trip Designer · ⌘F Favourites · ⌘, Preferences
 *   - Designing: (left) ⌘S Save preset | (right) ⌘1 Where · ⌘2 What · ⌘3 When · ⌘4 Conditions · ⌘↩ Deploy
 *   - Deployed:  ⌘G Gear · ⌘J Journal · ⌘B Briefing · ⌘D Deploy
 */
function globalMountFooter(container) {
  if (!container) return;

  function shortcutsHtml(mode) {
    if (mode === 'designing') {
      return `
        <span class="footer-shortcuts" id="footer-shortcuts">
          <span class="footer-shortcut" style="margin-right:auto;">⌘S Save preset</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘1 Where</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘2 What</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘3 When</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘4 Conditions</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘↩ Deploy</span>
        </span>
      `;
    }
    if (mode === 'deployed') {
      return `
        <span class="footer-shortcuts" id="footer-shortcuts">
          <span class="footer-shortcut">⌘G Gear</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘J Journal</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘B Briefing</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘D Deploy</span>
        </span>
      `;
    }
    // dashboard (default)
    return `
      <span class="footer-shortcuts" id="footer-shortcuts">
        <span class="footer-shortcut">⌘N New Trip</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">⌘D Trip Designer</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">⌘F Favourites</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">⌘, Preferences</span>
      </span>
    `;
  }

  function render(mode) {
    container.innerHTML = `
      <div class="footer-inner">
        <span id="footer-mode-pulse" class="footer-mode-pulse" role="status" aria-live="polite" aria-atomic="true"></span>
        ${shortcutsHtml(mode)}
        <span class="footer-build-info">
          <span class="footer-build-label">BUILD</span>
          <span class="footer-build-version">local-dev</span>
        </span>
      </div>
    `;
    const pulse = container.querySelector('#footer-mode-pulse');
    if (pulse && window.globalShellMode) {
      pulse.textContent = window.globalShellMode.label(mode);
      pulse.dataset.mode = mode;
    }
  }

  const initial = (window.globalShellMode && window.globalShellMode.currentMode) || 'dashboard';
  render(initial);
  if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
    window.globalShellMode.onChange(render);
  }
}

// Auto-register with the shell registry when this module evaluates.
// Both window globals must exist BEFORE this module runs — the include
// order in src/views/index-shell.html places registry.mjs + shellMode.mjs
// BEFORE ChromeMounts.mjs so the order is: registry singleton → mode
// singleton → mount registration.
if (typeof window !== 'undefined') {
  if (window.globalShellRegistry) {
    window.globalShellRegistry.register('topbar', globalMountTopbar);
    window.globalShellRegistry.register('footer', globalMountFooter);
  }
  window.globalMountTopbar = globalMountTopbar;
  window.globalMountFooter = globalMountFooter;
  window.globalRefreshTopbarData = globalRefreshTopbarData;
}
