/**
 * SidebarState.mjs — configurable sidebar state + global API.
 * ===========================================================
 * Owns the persisted preferences that drive the left rail layout and
 * behavior (the ⋯ rail menu and Preferences both route through the
 * global setters below):
 *   td_sidebar_enabled  ('true' | 'false', default tier-aware) — master on/off.
 *                      No stored key = basic users get the sidebar hidden
 *                      (canvas-first; the ☰ reopen tab + dashboard Customize
 *                      switch restore it), pro/dev users keep it visible.
 *   td_sidebar_behavior ('fixed' | 'auto-hide', default 'fixed')
 *   td_sidebar_labels   ('true' | 'false', default 'false') — icon + text
 *
 * globalApplySidebarState() maps these onto #shell classes consumed by
 * Shell.html + Rail.html:
 *   .sidebar-disabled  → rail column collapses, rail hidden, a floating
 *                        reopen tab opens the rail ⋯ menu (never a trap)
 *   .sidebar-auto-hide → rail becomes a slide-over overlay revealed on
 *                        hover/focus via a full-height peek tab at the
 *                        left edge (hover-only — the strip never changes
 *                        the sidebar behavior)
 *   .sidebar-labels    → rail widens (--shell-rail-w) and tabs show icon
 *                        + label
 *
 * Extracted from RailMounts.mjs (2026-08) so that file stays under the
 * AGENTS.md line cap. Included by src/views/index-shell.html BEFORE
 * RailMounts.mjs; RailMounts calls window.globalApplySidebarState() at
 * runtime (guarded), so include order only matters for the auto-register
 * registrations, not for correctness of the mount path.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js (group 24d).
 */

const SIDEBAR_ENABLED_KEY = 'td_sidebar_enabled';
const SIDEBAR_BEHAVIOR_KEY = 'td_sidebar_behavior';
const SIDEBAR_LABELS_KEY = 'td_sidebar_labels';

function sidebarStorage() {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} };
}

/**
 * Resolve the user tier through the canonical seam, falling back to the
 * persisted `user_tier` key (the same key globalGetUserTier reads) so the
 * sidebar default works even before PluginsManager has loaded.
 */
function sidebarUserTier() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalGetUserTier === 'function') {
      return window.globalGetUserTier();
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('user_tier') === 'pro' ? 'pro' : 'basic';
    }
  } catch (_) { /* fall through */ }
  return 'basic';
}

/**
 * Master on/off. An explicit `td_sidebar_enabled` key always wins (the
 * ⋯ menu / Preferences / dashboard Customize switches write it). Without
 * one, default to enabled so new users get the rail; existing users with an
 * explicit stored value keep their choice.
 */
function sidebarEnabled() {
  const stored = sidebarStorage().getItem(SIDEBAR_ENABLED_KEY);
  if (stored !== null && stored !== undefined) return stored !== 'false';
  return true;
}

function sidebarBehavior() {
  // Default auto-hide for new users (TODO 14); explicit stored value wins.
  const stored = sidebarStorage().getItem(SIDEBAR_BEHAVIOR_KEY);
  if (stored === 'fixed') return 'fixed';
  return 'auto-hide';
}

function sidebarLabels() {
  // Default labels on for new users (TODO 14); explicit stored value wins.
  const stored = sidebarStorage().getItem(SIDEBAR_LABELS_KEY);
  if (stored === 'false') return false;
  return true;
}

/**
 * Compute the rail overlay bounds for auto-hide mode. The rail leaves the
 * grid (column collapses to 0) and becomes a fixed overlay that must line
 * up with where its grid row used to be: below the topbar + header, above
 * the footer. Reads the live chrome heights and stamps --rail-top /
 * --rail-bottom onto #shell so BOTH the rail overlay and the full-height
 * peek tab (Shell.html consumes the vars) share the same vertical band.
 * Custom properties inherit, so stamping once on the shell is enough.
 */
function computeRailOverlayBounds() {
  if (typeof document === 'undefined') return;
  const shell = document.getElementById('shell');
  if (!shell) return;
  const topbar = document.getElementById('shell-topbar');
  const header = document.getElementById('shell-header');
  const footer = document.getElementById('shell-footer');
  const top = (topbar ? topbar.offsetHeight : 0) + (header ? header.offsetHeight : 0);
  const bottom = footer ? footer.offsetHeight : 0;
  try {
    shell.style.setProperty('--rail-top', (top || 34) + 'px');
    shell.style.setProperty('--rail-bottom', (bottom || 28) + 'px');
  } catch (_) { /* style may be unavailable in sandboxes */ }
}

/**
 * Keep the floating edge affordances in sync with the sidebar state.
 *   - Peek tab (auto-hide): a full-height strip at the left edge that
 *     reveals the sliding rail on hover, and on click moves focus into
 *     the first rail button so keyboard users can reach a hidden
 *     sidebar (focus-within keeps the overlay open). Hover-only — the
 *     strip never changes the sidebar behavior. Created lazily and
 *     removed when no longer needed so the DOM stays clean.
 *   - Reopen tab (disabled): opens the rail ⋯ menu (which carries the
 *     "Show sidebar" switch) so a disabled sidebar is never a dead end.
 */
function syncSidebarEdgeTabs(enabled, behavior) {
  if (typeof document === 'undefined') return;
  const shell = document.getElementById('shell');
  if (!shell) return;

  let peek = document.getElementById('sidebar-peek-tab');
  let reopen = document.getElementById('sidebar-reopen-tab');

  if (enabled && behavior === 'auto-hide') {
    if (!peek) {
      peek = document.createElement('button');
      peek.type = 'button';
      peek.id = 'sidebar-peek-tab';
      peek.className = 'sidebar-edge-tab sidebar-edge-tab--peek';
      peek.setAttribute('aria-label', 'Show sidebar');
      peek.setAttribute('title', 'Show sidebar');
      peek.textContent = '»';
      peek.addEventListener('click', function () {
        // Reveal + move keyboard focus into the rail (focus-within keeps
        // the overlay open until the user tabs past the last rail button).
        // Hover-only affordance: clicking the strip does NOT change the
        // sidebar behavior (no click-to-pin).
        const rail = document.getElementById('shell-rail');
        if (!rail) return;
        const first = rail.querySelector('.rail-tab');
        if (first && typeof first.focus === 'function') first.focus();
      });
      shell.appendChild(peek);
    }
  } else if (peek && peek.parentNode) {
    peek.parentNode.removeChild(peek);
  }

  if (!enabled) {
    if (!reopen) {
      reopen = document.createElement('button');
      reopen.type = 'button';
      reopen.id = 'sidebar-reopen-tab';
      reopen.className = 'sidebar-edge-tab sidebar-edge-tab--reopen';
      reopen.setAttribute('aria-label', 'Sidebar options');
      reopen.setAttribute('title', 'Sidebar options');
      reopen.textContent = '☰';
      reopen.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (typeof window.globalOpenRailContextMenu === 'function') {
          try { window.globalOpenRailContextMenu(reopen); } catch (_) { /* best-effort */ }
        }
      });
      shell.appendChild(reopen);
    }
  } else if (reopen && reopen.parentNode) {
    reopen.parentNode.removeChild(reopen);
  }
}

/**
 * Apply the persisted sidebar preferences to the DOM: toggle the shell
 * classes, keep the edge affordances in sync, and re-anchor the overlay
 * when auto-hide is active. Idempotent — safe to call on mount, after
 * every rail refresh, and from the global setters.
 */
function applySidebarState() {
  if (typeof document === 'undefined') return;
  const shell = document.getElementById('shell');
  if (!shell) return;
  const enabled = sidebarEnabled();
  const behavior = sidebarBehavior();
  const labels = sidebarLabels();
  try {
    shell.classList.toggle('sidebar-disabled', !enabled);
    shell.classList.toggle('sidebar-auto-hide', enabled && behavior === 'auto-hide');
    shell.classList.toggle('sidebar-labels', enabled && labels);
  } catch (_) { /* classList may be unavailable in sandboxes */ }
  syncSidebarEdgeTabs(enabled, behavior);
  if (enabled && behavior === 'auto-hide') computeRailOverlayBounds();
}

let _railResizeWired = false;
function globalWireRailResizeGuard() {
  if (_railResizeWired || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  _railResizeWired = true;
  let _t = 0;
  window.addEventListener('resize', function () {
    if (sidebarBehavior() !== 'auto-hide') return;
    clearTimeout(_t);
    _t = setTimeout(function () {
      computeRailOverlayBounds();
    }, 120);
  });
  // The topbar can wrap to a second row (narrow width / large font scale)
  // without a window resize; keep the auto-hide rail overlay bounds in step
  // with the live chrome heights.
  if (typeof ResizeObserver === 'function' && typeof document !== 'undefined') {
    ['shell-topbar', 'shell-header', 'shell-footer'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      try {
        var ro = new ResizeObserver(function () {
          if (sidebarBehavior() === 'auto-hide') computeRailOverlayBounds();
        });
        ro.observe(el);
      } catch (_) { /* best-effort */ }
    });
  }
}

// ── Global API — the single mutation seam for the ⋯ menu + Preferences ──
// Getters expose the persisted state; setters persist + re-apply + refresh
// the rail so every surface reads/writes through the same contract. All
// symbols are declared in TRIP_DIALED_MANIFEST (TripDialedBridge.mjs) with
// owner + removal target before registration is allowed.
if (typeof window !== 'undefined') {
  TripDialed.register('globalIsSidebarEnabled', sidebarEnabled);
  TripDialed.register('globalGetSidebarBehavior', sidebarBehavior);
  TripDialed.register('globalGetSidebarLabels', sidebarLabels);
  TripDialed.register('globalApplySidebarState', applySidebarState);
  TripDialed.register('globalWireRailResizeGuard', globalWireRailResizeGuard);
  TripDialed.register('globalSetSidebarEnabled', function (value) {
    sidebarStorage().setItem(SIDEBAR_ENABLED_KEY, value ? 'true' : 'false');
    applySidebarState();
    if (typeof window.globalRefreshSidebar === 'function') window.globalRefreshSidebar();
  });
  TripDialed.register('globalSetSidebarBehavior', function (value) {
    sidebarStorage().setItem(SIDEBAR_BEHAVIOR_KEY, value === 'auto-hide' ? 'auto-hide' : 'fixed');
    applySidebarState();
    if (typeof window.globalRefreshSidebar === 'function') window.globalRefreshSidebar();
  });
  TripDialed.register('globalSetSidebarLabels', function (value) {
    sidebarStorage().setItem(SIDEBAR_LABELS_KEY, value ? 'true' : 'false');
    applySidebarState();
    if (typeof window.globalRefreshSidebar === 'function') window.globalRefreshSidebar();
  });
  // Apply persisted/default sidebar state once #shell exists (TODO 14 defaults).
  try { applySidebarState(); } catch (_) { /* best-effort */ }
}
