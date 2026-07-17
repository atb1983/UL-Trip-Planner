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
 * A.1 helper — resolve the user's home coords + name from the canonical
 * Phase 104 PR-N localStorage pair (`user_location_coords`, `user_location_name`).
 * Falls back to the legacy `td_home_location` shape `{lat, lon, city, name}`
 * so users with cached legacy data see real values until they next hit
 * the Set-Location CTA. Returns `{ lat, lon, name }` (any field may be null/empty).
 * Pure / defensive — try/catch on every read.
 */
function _resolveHomeCoords() {
  var out = { lat: null, lon: null, name: '' };
  if (typeof window === 'undefined' || !window.localStorage) return out;
  try {
    var coordRaw = window.localStorage.getItem('user_location_coords');
    if (coordRaw) {
      var coord = JSON.parse(coordRaw);
      if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
        out.lat = coord.lat;
        out.lon = coord.lon;
      }
    }
    var nameRaw = window.localStorage.getItem('user_location_name');
    if (nameRaw) out.name = String(nameRaw);
    if (out.lat !== null && out.name) return out;
  } catch (_) { /* fall through to legacy */ }
  if (out.lat === null) {
    try {
      var locRaw = window.localStorage.getItem('td_home_location');
      if (locRaw) {
        var loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number' && typeof loc.lon === 'number') {
          out.lat = loc.lat;
          out.lon = loc.lon;
          if (!out.name) out.name = loc.city || loc.name || '';
        }
      }
    } catch (_) { /* swallow */ }
  }
  return out;
}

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
        <span class="topbar-draft-pill" id="topbar-draft-pill" role="status" aria-live="polite" aria-atomic="true" style="display: none;" title="Draft auto-saved">
          <span aria-hidden="true">📝</span> <span id="topbar-draft-pill-text">Draft auto-saved</span>
        </span>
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
  // A.1 fix — localStorage key unification. EVERY setter in the codebase
  // (Phase 104 PR-N location prompt, MapView select, TripDesignerView
  // location validator, ModalsController handlers, DialogSavedLocation,
  // Login onboarding, FloatingWeatherWidget) writes to the canonical
  // `user_location_coords` + `user_location_name` pair. The topbar was the
  // only consumer to read the orphan `td_home_location` key, so the sun
  // + location chips stayed stuck at `--:--`/fallback forever for real
  // users. Read canonical first, fall back to legacy for cached users.
  try {
    let lat = null, lon = null;
    try {
      var homed = _resolveHomeCoords();
      if (homed && typeof homed.lat === 'number' && typeof homed.lon === 'number') {
        lat = homed.lat; lon = homed.lon;
      }
    } catch (_) { /* best-effort */ }
    if (lat != null && lon != null) {
      const times = _computeSunTimes(lat, lon);
      // Compute-and-write the sun chips + location chip on every topbar mount.
      // Earlier the topbar mount only wrote these on a later `globalRefreshTopbarData`
      // call (which never fired for users without OpenWeather key). Computing
      // directly here keeps the chips in sync with whatever canonical location
      // the user has set, even on cold-start.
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
    // Location chip — same canonical-keys fix as the sun chips above.
    // Falls back to coordinates (lat,lon) so the user always sees
    // SOMETHING matching their set location, not the orphan-key default.
    const locEl = container.querySelector('#topbar-location');
    if (locEl) {
      const span = locEl.querySelector('span:last-child');
      if (span) {
        let loc = '\u2014';
        try {
          var homedLoc = _resolveHomeCoords();
          if (homedLoc && homedLoc.name) loc = homedLoc.name;
          else if (homedLoc && typeof homedLoc.lat === 'number' && typeof homedLoc.lon === 'number') {
            loc = homedLoc.lat.toFixed(2) + ', ' + homedLoc.lon.toFixed(2);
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
      // UX polish — make the user pill a click target that opens the
      // existing `globalOpenProfileModal` so the user can set their
      // displayName / initial instead of being stuck on "Guest" until
      // they discover the Profile dialog manually. Mirrors the
      // MainHeader.html + Onboarding_Home.html patterns that already
      // attach `globalOpenProfileModal()` to the legacy user pill.
      // Defensive: typeof guard so a missing opener (test sandbox) doesn't
      // throw — silently not-clickable is preferable to a hard error.
      try {
        var alreadyWired = userEl.getAttribute('data-td-profile-wired') === 'true';
        if (!alreadyWired) {
          userEl.setAttribute('role', 'button');
          userEl.setAttribute('tabindex', '0');
          userEl.setAttribute('title', 'Open profile');
          if (typeof window !== 'undefined' && typeof window.globalOpenProfileModal === 'function') {
            userEl.addEventListener('click', function () {
              try { window.globalOpenProfileModal(); } catch (_) { /* best-effort */ }
            });
            userEl.addEventListener('keydown', function (ev) {
              if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
              ev.preventDefault();
              try { window.globalOpenProfileModal(); } catch (_) {}
            });
          }
          userEl.setAttribute('data-td-profile-wired', 'true');
        }
      } catch (_) { /* best-effort: don't break mount if DOM odd */ }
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

// A.9 PR-N — topbar "Draft auto-saved Xs ago" pill. Polls
// window.__tdDraftLastSavedAt every 1s; when non-null + recent (within
// 24h), renders the pill with the elapsed-time text. When stale or
// null, hides the pill. Cheap poll (1 DOM textContent update) — no
// event coupling to TripDesignerView.mjs.
(function globalMountDraftPill() {
  if (typeof window === 'undefined') return;
  function tick() {
    const pill = document.getElementById('topbar-draft-pill');
    const text = document.getElementById('topbar-draft-pill-text');
    if (!pill || !text) return;
    const last = window.__tdDraftLastSavedAt || 0;
    if (!last) { pill.style.display = 'none'; return; }
    const agoSec = Math.floor((Date.now() - last) / 1000);
    if (agoSec > 86400) { pill.style.display = 'none'; return; }
    let agoText;
    if (agoSec < 60) agoText = agoSec + 's ago';
    else if (agoSec < 3600) agoText = Math.floor(agoSec / 60) + 'm ago';
    else agoText = Math.floor(agoSec / 3600) + 'h ago';
    text.textContent = 'Draft auto-saved ' + agoText;
    pill.style.display = '';
  }
  tick();
  setInterval(tick, 1000);
})();

// A.9 PR-N — keyboard shortcuts for Trip Designer mode. Fires only when
// shell mode === 'designing'. Maps:
//   ⌘S  → Save as Preset (click #td-btn-preset)
//   ⌘↩  → Deploy (click #td-btn-create, only when not aria-disabled)
//   ⌘1-4 → Scroll + focus the section heading
// Shortcuts are chrome (per the A.7 / A.8 reviewer recommendation that
// chrome owns chrome); TripDesignerView.mjs doesn't need to know about
// them.
function globalMountKeyboardShortcuts() {
  if (typeof document === 'undefined') return;
  document.addEventListener('keydown', function (ev) {
    if (!ev || (!ev.metaKey && !ev.ctrlKey)) return;
    if (!window.globalShellMode || window.globalShellMode.currentMode !== 'designing') return;
    const key = (ev.key || '').toLowerCase();
    try {
      if (key === 's') {
        ev.preventDefault();
        const btn = document.getElementById('td-btn-preset');
        if (btn) btn.click();
      } else if (key === 'enter') {
        ev.preventDefault();
        const createBtn = document.getElementById('td-btn-create');
        if (createBtn && createBtn.getAttribute('aria-disabled') !== 'true') createBtn.click();
      } else if (key === '1' || key === '2' || key === '3' || key === '4') {
        ev.preventDefault();
        const map = { '1': 'td-sec-where', '2': 'td-sec-what', '3': 'td-sec-when', '4': 'td-sec-cond' };
        const sec = document.getElementById(map[key]);
        if (sec) {
          sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          const heading = sec.querySelector('.title');
          if (heading && typeof heading.focus === 'function') heading.focus();
        }
      }
    } catch (err) { console.warn('[ChromeMounts] shortcut handler threw:', err); }
  });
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
