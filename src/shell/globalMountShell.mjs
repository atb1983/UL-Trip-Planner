/**
 * globalMountShell.mjs — P1.1 + P1.2 + P1.3 + P1.4 PR-N — entry point for the workspace shell.
 * ============================================================================
 *
 * Reads the shell feature flag (with localStorage persistence) and
 * conditionally mounts the new shell.
 *
 * Default-on (opt-out) since the dashboard is now considered the canonical
 * boot path. URL params + localStorage overrides:
 *   - `?shell=new` enables + persists to localStorage.td_shell_v2 = 'true'.
 *     (Equivalent to the legacy opt-in; preserved for backwards compat with
 *     users who landed here via the old URL.)
 *   - `?shell=old` writes localStorage.td_shell_v2 = 'false' (NOT removes
 *     the key — we need the explicit 'false' so the next page load still
 *     opts out). Returns false so the user lands in the legacy view.
 *   - localStorage alone (no URL param): anything other than an explicit
 *     'false' value enables the new shell. So:
 *       - new users (no key)             → new shell ON
 *       - existing 'true' users          → new shell ON (unchanged)
 *       - users who visited `?shell=old` → legacy (explicit 'false')
 *   - Kill-switch: any user hitting JS errors in the new shell can append
 *     `?shell=old` to opt back to the legacy Onboarding_Home dashboard.
 *   - When active:
 *     1. P1.2: initialize the shell mode (reads `?mode=` + localStorage,
 *        applies `#shell.shell-mode-*` class so mode-aware chrome gets
 *        the correct `--shell-chroma` accent on first paint).
 *     2. Add `.shell-active-suppressed` to `#setup-view` (CSS hides it
 *        via `#setup-view.shell-active-suppressed { display: none !important; }`).
 *     3. Add `.active-new-shell` to `#shell` (CSS flips to `display: grid`).
 *     4. Dispatch `globalShellRegistry.executeAll()` to mount every
 *        registered chrome component (topbar, footer, future rail).
 *
 * Why opt-in? The legacy wizard/result flow is still the canonical
 * user experience; flipping the default would break every returning
 * user's boot path. The P1.x sprint ships the skeleton + feature flag;
 * P1.2 fills in the topbar + footer chrome (green = dashboard mode).
 * P1.3 fills in the rail. P2/P3/P4 ship the actual views (Dashboard /
 * Trip Designer / Active Trip) — at that point we can flip to
 * opt-out / default-on.
 *
 * Re: the GAS `import` gotcha — this module is inlined into a single
 * `<script type="module">` block in src/views/index-shell.html via
 * `<?!= include('src/shell/globalMountShell.mjs'); ?>`. Module imports
 * survive the include as literal `import` statements the browser tries
 * to resolve relative to public/index.html (returning text/html from
 * the Express SPA fallback). The P1.1 dev-mode fix changed the registry
 * import to a `window.globalShellRegistry` reference.
 *
 * `globalShellRegistry` (used below without a `window.` prefix) is
 * in module scope because registry.mjs is included BEFORE this module
 * in the same `<script type="module">` block — its `const` declaration
 * is visible to subsequent top-level code in the same module.
 *
 * Tests: src/shell/shell.tests.js
 *  - checkShellFeatureFlag: URL + localStorage matrix (new/old/absent)
 *  - globalMountShell: feature-flag off ⇒ no-op; on ⇒ mounts + dispatches
 *  - globalMountShell: applies shell-mode-* class BEFORE .active-new-shell (P1.2)
 */

/**
 * Re: the GAS `import` gotcha — this module is inlined into a single
 * `<script type="module">` block in src/views/index-shell.html via
 * `<?!= include('src/shell/globalMountShell.mjs'); ?>`. Module imports
 * survive the include as literal `import` statements the browser tries
 * to resolve relative to public/index.html — returning text/html from
 * the Express SPA fallback (404 → index.html → text/html blocked by
 * X-Content-Type-Options: nosniff). NO `import` statement above; we
 * rely on registry.mjs being included BEFORE this file in the same
 * `<script type="module">` block, putting `const globalShellRegistry`
 * in module scope for `globalMountShell()` to reference directly.
 *
 * This is the same P1.1 dev-mode fix pattern that was used for the
 * original registry import. The test infrastructure's `stripEsm()` no-ops
 * on the absence of any `import` keyword (registry is still in scope
 * because stripEsm keeps the const declarations).
 */

/**
 * localStorage key for the persisted flag (matches project convention of `td_*`).
 * Possible values:
 *   - `'true'`  — user explicitly enabled the new shell (or visited `?shell=new`)
 *   - `'false'` — user explicitly opted out (visited `?shell=old`)
 *   - absent    — new user, no preference recorded yet (defaults to enabled)
 */
const SHELL_FLAG_KEY = 'td_shell_v2';

/**
 * Parse the `?shell=<new|old>` query param + localStorage flag.
 * URL params take precedence (so `?shell=old` clears a stale
 * localStorage entry, and `?shell=new` sets it on first visit).
 *
 * @returns {boolean} — true if the new shell should be mounted
 */
export function checkShellFeatureFlag() {
  if (typeof window === 'undefined') return false;
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const urlFlag = urlParams.get('shell');
    if (urlFlag === 'new') {
      try { window.localStorage.setItem(SHELL_FLAG_KEY, 'true'); } catch (_) {}
      return true;
    }
    if (urlFlag === 'old') {
      // Write explicit 'false' (NOT removeItem) so the opt-out persists
      // across subsequent reloads. Without this, a user who visits
      // ?shell=old once would land in legacy, then a later reload (no
      // URL param) would re-enable the shell because the key is gone.
      try { window.localStorage.setItem(SHELL_FLAG_KEY, 'false'); } catch (_) {}
      return false;
    }
  } catch (_) {
    // URLSearchParams can throw in weird sandbox environments — fall through to localStorage.
  }
  try {
    const stored = window.localStorage.getItem(SHELL_FLAG_KEY);
    // Default ON. Only an explicit 'false' opts the user out. Absent key,
    // 'true', null, or any other value all enable the shell. This is the
    // post-P2.1 flip: P2.1 (welcome hero + 3 widgets) is the canonical
    // dashboard, so the new shell should land by default; the legacy
    // Onboarding_Home is opt-in via `?shell=old` as a kill-switch.
    return stored !== 'false';
  } catch (_) {
    // localStorage unavailable (private browsing, test sandbox) — default
    // ON so the user gets the canonical dashboard rather than legacy.
    return true;
  }
}

/**
 * Mount the workspace shell. Idempotent: if `#shell` isn't in the DOM
 * (e.g. the Shell.html include didn't ship), this no-ops cleanly and
 * reports the reason in the return value.
 *
 * @returns {{mounted: boolean, dispatched: string[], missing: string[], errored: string[], reason?: string}}
 */
export function globalMountShell() {
  if (typeof document === 'undefined') {
    return { mounted: false, dispatched: [], missing: [], errored: [], reason: 'no document (server-side?)' };
  }
  if (!checkShellFeatureFlag()) {
    return { mounted: false, dispatched: [], missing: [], errored: [], reason: 'feature flag off' };
  }
  const shellEl = document.getElementById('shell');
  if (!shellEl) {
    return { mounted: false, dispatched: [], missing: [], errored: [], reason: '#shell not in DOM' };
  }

  // P1.2: initialize the shell mode BEFORE activating the grid. The
  // mode CSS class (shell-mode-dashboard | designing | deployed) must
  // be on #shell before .active-new-shell flips display:grid — otherwise
  // --shell-chroma is undefined on first paint and the mode-aware
  // chrome (topbar badge border + footer pulse text) renders with the
  // fallback default color (cyan), not the resolved mode accent.
  // Reading order: `?mode=` flag > localStorage `td_shell_mode` > default.
  if (typeof window !== 'undefined' && window.globalShellMode
      && typeof window.globalShellMode.init === 'function') {
    window.globalShellMode.init();
  }

  // Hide the legacy wizard/dashboard so the new shell has the viewport.
  // The legacy `<div id="setup-view" data-region="mission-dashboard">` is the
  // visible container for the 5-step onboarding flow + dashboard + tabs.
  // Hiding it (rather than removing) is reversible for debug — flip the flag
  // off + reload, the legacy view comes back.
  const setupView = document.getElementById('setup-view');
  if (setupView) setupView.classList.add('shell-active-suppressed');
  // Reveal the new shell. The CSS in Shell.html sets `#shell { display: none }`
  // by default; we toggle `active-new-shell` to flip it to `display: grid`.
  shellEl.classList.add('active-new-shell');
  // Dispatch every registered mount function to its slot.
  const result = globalShellRegistry.executeAll();
  return { mounted: true, ...result };
}

// Mirror to window for legacy-script callers + inline-handler compatibility.
if (typeof window !== 'undefined') {
  window.globalMountShell = globalMountShell;
  window.checkShellFeatureFlag = checkShellFeatureFlag;
}

// NOTE: The auto-mount bootstrap (DOMContentLoaded + document.fonts.ready
// + globalMountShell() call) lives in src/views/index-shell.html as a
// sibling statement in the same <script type="module"> block. This module
// is pure exports + window assignments + one import — no side effects on
// import — so test sandboxes (vm.runInContext) don't accidentally fire
// the mount. The import is preserved because the test's stripEsm() removes
// it at eval-time, leaving `globalShellRegistry` in module scope.
