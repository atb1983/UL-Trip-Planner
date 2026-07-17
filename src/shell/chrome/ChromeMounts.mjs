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
        <span class="topbar-shell-version" data-shell-version="v2" aria-label="Workspace shell version 2" title="New workspace shell — default since P1.5">SHELL v2</span>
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

  // --- P2.10: Populate topbar right-zone context chips (best-effort) ---
  try {
    const sunEl = container.querySelector('#topbar-sunrise');
    if (sunEl) {
      const h = new Date().getHours();
      const timeStr = (h < 12 ? h + ':00 AM' : h > 12 ? (h - 12) + ':00 PM' : '12:00 PM');
      const span = sunEl.querySelector('span:last-child');
      if (span) span.textContent = timeStr;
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
  try {
    const userEl = container.querySelector('#topbar-user');
    if (userEl) {
      const avatar = userEl.querySelector('.topbar-user-avatar');
      const name = userEl.querySelector('.topbar-user-name');
      let displayName = 'Guest';
      let initial = '?';
      try {
        const raw = window.localStorage && window.localStorage.getItem('td_user_profile');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.name) {
            displayName = parsed.name;
            initial = String(parsed.name).charAt(0).toUpperCase();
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
}
