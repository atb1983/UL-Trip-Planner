/**
 * globalMountShell.mjs — P1.1 + P1.2 + P1.3 + P1.4 + P1.6 PR-N — entry point for the workspace shell.
 * ============================================================================================
 *
 * P1.6 SHELL DECOMMISSION (2026-07-16):
 * The shell feature flag system (P1.1–P1.4) — the URL param opt-out, the
 * persisted localStorage preference, and the flag-reader function — is
 * fully removed. The new workspace shell is the SINGLE, canonical shell
 * for all users. There is no opt-out, no kill-switch, no flag check.
 *
 * What replaced the flag:
 *   - Legacy <div id="setup-view"> is now PERMANENTLY hidden via an
 *     unconditional display:none!important rule in Shell.html.
 *     No class toggle, no conditional suppression.
 *   - #shell flips to display:grid on mount — the CSS default
 *     (#shell { display:none }) is overridden by .active-new-shell.
 *   - globalMountShell() is idempotent and always runs (when #shell
 *     exists in the DOM). The function returns a result object so test
 *     sandboxes + callers can introspect what mounted.
 *
 * Migration for existing users:
 *   - Users with a stored opt-out preference: it becomes a no-op
 *     (this module no longer reads the storage key). They automatically
 *     get the new shell on next page load.
 *   - Users with a stored opt-in preference: no change.
 *   - New users (no key): no change.
 *   - Users who relied on the URL opt-out param as a kill-switch: the
 *     URL param is now silently ignored. (If a regression surfaces, we
 *     can add a temporary diagnostic URL param in a follow-up — but
 *     the goal is "legacy never renders", not "legacy is still
 *     escape-hatchable".))
 *
 * When active (always, now):
 *   1. P1.2: initialize the shell mode (reads `?mode=` + localStorage,
 *      applies `#shell.shell-mode-*` class so mode-aware chrome gets
 *      the correct `--shell-chroma` accent on first paint).
 *   2. Add `.active-new-shell` to `#shell` (CSS flips to `display: grid`).
 *   3. Dispatch `globalShellRegistry.executeAll()` to mount every
 *      registered chrome component (topbar, footer, rail).
 *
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
 * `globalShellRegistry` (used below without a `window.` prefix) is
 * in module scope because registry.mjs is included BEFORE this module
 * in the same `<script type="module">` block — its `const` declaration
 * is visible to subsequent top-level code in the same module.
 *
 * Tests: src/shell/shell.tests.js
 *  - globalMountShell: ALWAYS mounts (no flag check) → returns mounted=true
 *  - globalMountShell: returns reason="#shell not in DOM" when DOM missing
 *  - globalMountShell: returns reason="no document (server-side?)" for SSR
 *  - globalMountShell: applies shell-mode-* class BEFORE .active-new-shell (P1.2)
 *  - Decommission assertion: no flag-related literal references in source (e.g.
 *    no storage key, no URL param handling, no legacy function names)
 */

/**
 * Mount the workspace shell. Idempotent: if `#shell` isn't in the DOM
 * (e.g. the Shell.html include didn't ship), this no-ops cleanly and
 * reports the reason in the return value.
 *
 * P1.6: The function ALWAYS mounts (when `#shell` exists). No feature
 * flag check, no URL param handling, no localStorage read. Legacy
 * `#setup-view` is hidden via CSS in Shell.html — no class manipulation
 * needed here.
 *
 * @returns {{mounted: boolean, dispatched: string[], missing: string[], errored: string[], reason?: string}}
 */
export function globalMountShell() {
  if (typeof document === 'undefined') {
    return { mounted: false, dispatched: [], missing: [], errored: [], reason: 'no document (server-side?)' };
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

  // Reveal the new shell. The CSS in Shell.html sets `#shell { display: none }`
  // by default; we toggle `active-new-shell` to flip it to `display: grid`.
  shellEl.classList.add('active-new-shell');
  // Dispatch every registered mount function to its slot.
  const result = globalShellRegistry.executeAll();
  return { mounted: true, ...result };
}

// Mirror to window for legacy-script callers + inline-handler compatibility.
// purpose — the flag system is decommissioned). If a downstream caller
if (typeof window !== 'undefined') {
  TripDialed.register('globalMountShell', globalMountShell);
}

// NOTE: The auto-mount bootstrap (DOMContentLoaded + document.fonts.ready
// + globalMountShell() call) lives in src/views/index-shell.html as a
// sibling statement in the same <script type="module"> block. This module
// is pure exports + window assignments + one import — no side effects on
// import — so test sandboxes (vm.runInContext) don't accidentally fire
// the mount. The import is preserved because the test's stripEsm() removes
// it at eval-time, leaving `globalShellRegistry` in module scope.