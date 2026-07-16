/**
 * globalMountShell — P1.1 PR-N — entry point for the workspace shell.
 * ===================================================================
 *
 * Reads the `?shell=new` feature flag (with localStorage persistence)
 * and conditionally mounts the new shell:
 *   - Default off (opt-in). `?shell=new` enables + persists to
 *     localStorage.td_shell_v2 = 'true'.
 *   - `?shell=old` clears the flag + removes the localStorage entry.
 *   - localStorage alone (no URL param) reads the persisted flag.
 *   - When active, hides the legacy wizard region (#setup-view) and
 *     reveals the new shell (#shell, which starts with display:none
 *     in Shell.html's <style>).
 *
 * Why opt-in? The legacy wizard/result flow is still the canonical
 * user experience; flipping the default would break every returning
 * user's boot path. The P1.x sprint ships the skeleton + feature flag;
 * P1.2/P1.3 fill in the actual chrome (rail nav, trip card meta,
 * inspector panels) — at that point we can flip to opt-out / default-on.
 *
 * Usage:
 *   <script type="module">
 *     <?!= include('src/shell/globalMountShell.mjs'); ?>
 *   </script>
 *
 * Tests: src/shell/shell.tests.js
 *  - checkShellFeatureFlag: URL + localStorage matrix (new/old/absent)
 *  - globalMountShell: feature-flag off ⇒ no-op; on ⇒ mounts + dispatches
 */

// P1.1 dev-mode fix: ESM `import './registry.mjs'` survives the GAS
// include() pipeline as a literal `import` statement in the inlined
// <script type="module"> block. The browser resolves `./registry.mjs`
// relative to public/index.html → http://host/registry.mjs, which the
// local Express server doesn't serve, so the browser fetches the SPA
// fallback (text/html) and blocks the module. Reference via window
// instead — registry.mjs mirrors its singleton to window.globalShellRegistry
// at the bottom of the file, and index-shell.html inlines registry.mjs
// BEFORE globalMountShell.mjs so the window global is set by the time
// globalMountShell() runs.

/** localStorage key for the persisted flag (matches project convention of `td_*`). */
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
      try { window.localStorage.removeItem(SHELL_FLAG_KEY); } catch (_) {}
      return false;
    }
  } catch (_) {
    // URLSearchParams can throw in weird sandbox environments — fall through to localStorage.
  }
  try {
    return window.localStorage.getItem(SHELL_FLAG_KEY) === 'true';
  } catch (_) {
    return false;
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
  const result = window.globalShellRegistry.executeAll();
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
// is pure exports + window assignments — no side effects on import — so
// test sandboxes (vm.runInContext) don't accidentally fire the mount.