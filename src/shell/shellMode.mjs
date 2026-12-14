/**
 * shellMode.mjs — P1.2 PR-N — workspace shell mode state machine.
 * ==============================================================
 *
 * Tracks the current shell mode (`dashboard` | `designing` | `deployed` | `field`),
 * applies the matching CSS class to `#shell`, and notifies subscribers
 * on change. The mode is read from `?mode=<mode>` query param (e.g.,
 * `?mode=deployed`) with localStorage `td_shell_mode` as floor.
 * Default = `dashboard` (per Sprint 1 spec).
 *
 * Modes drive chrome accent (via `--shell-chroma` CSS var, defined in
 * src/shell/chrome/Shell.html) + footer pulse label:
 *   - dashboard (green)  — 🟢 READY TO PLAN
 *   - designing (purple) — 🟣 DRAFT MODE
 *   - deployed (cyan)   — 🔵 TRIP ACTIVE
 *
 * The singleton lives in module scope + window-mirrored for legacy
 * inline-handler compatibility (matches the ShellRegistry + InspectorSlot
 * patterns from P1.1). No `import` statements — references go via
 * `window.globalShellMode` because the GAS include pipeline inlines
 * each module into a single `<script type="module">` block; the
 * globalMountShell mounts the shell unconditionally (Phase 105 — no
 * shell flag; only the mode query param remains).
 *
 * Tests: src/shell/shell.tests.js (groups 13–16)
 */

const SHELL_MODE_KEY = 'td_shell_mode';
const DEFAULT_MODE = 'dashboard';
// FM-2: the phone breakpoint that auto-selects the field companion surface.
// Kept in JS (not read from CSS) because mode resolution happens before any
// layout: the class on #shell has to be right on first paint.
const FIELD_MODE_BREAKPOINT_PX = 480;

export class ShellMode {
  constructor() {
    this._currentMode = DEFAULT_MODE;
    this._previousMode = null;
    this._listeners = [];
    this.VALID_MODES = new Set(['dashboard', 'designing', 'deployed', 'field']);
  }

  /** @returns {string} current mode */
  get currentMode() {
    return this._currentMode;
  }

  /** @returns {string|null} the mode we were in before the last successful
   *  set() (null before any transition). Lets views decide their entrance
   *  animation direction: moving forward (dashboard→designing→deployed)
   *  slides in from the right, moving back slides in from the left. */
  get previousMode() {
    return this._previousMode;
  }

  /**
   * Switch to a new mode. No-ops if mode is invalid or already current.
   * Applies the CSS class + fires subscribers on successful transition.
   * @param {string} mode
   * @returns {boolean} true if the mode changed
   */
  set(mode) {
    if (!this.VALID_MODES.has(mode)) {
      // console.warn is sanctioned (AGENTS §4.5 — the no-console ban covers log/debug/info only)
      console.warn(`[ShellMode] invalid mode '${mode}', keeping current '${this._currentMode}'`);
      return false;
    }
    if (this._currentMode === mode) return false;
    this._previousMode = this._currentMode;
    this._currentMode = mode;
    // P4.6: Only persist non-transient modes. 'designing' is a transient
    // editing state that must NOT survive a page reload — the user should
    // land on 'dashboard' (the default) and resume their draft from there.
    // 'deployed' persists so active-trip chrome is correct on refresh.
    // FM-2: 'field' is derived from the viewport on every load, never stored —
    // persisting it would drop the user into the phone companion when they
    // widen the window.
    if (mode !== 'designing' && mode !== 'field') {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(SHELL_MODE_KEY, mode);
        }
      } catch (_) { /* localStorage may be unavailable */ }
    }
    this._applyClass(mode);
    // Marked BEFORE the subscribers run, so the surface they mount is already
    // inside the animating container on its first frame — the transition is
    // the container's, not each view's (see Shell.html).
    this._markCanvasTransition(this._previousMode || mode, mode);
    this._notify(mode);
    return true;
  }

  /**
   * Initialize the mode (call once on mount). Resolves the flag (URL >
   * localStorage > default), sets the module-scope current mode, applies
   * the CSS class. NOT a no-op when the resolved mode equals the
   * default — we always apply the class so #shell carries the mode
   * attribute on first paint (otherwise the first render uses the wrong
   * --shell-chroma token).
   * @returns {string} the resolved mode
   */
  init() {
    const mode = this.check();
    this._currentMode = mode;
    this._applyClass(mode);
    return mode;
  }

  /**
   * Parse the `?mode=<dashboard|designing|deployed>` query param + localStorage
   * flag. URL wins (so `?mode=deployed` overrides a stale localStorage entry).
   * @returns {string} resolved mode (defaults to DEFAULT_MODE)
   */
  check() {
    if (typeof window === 'undefined') return DEFAULT_MODE;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const urlFlag = urlParams.get('mode');
      if (urlFlag && this.VALID_MODES.has(urlFlag)) {
        // P4.6: Don't persist 'designing' from URL param either — it's
        // a transient state that should not survive a reload. FM-2: same
        // for 'field' (derived from the viewport on every load).
        if (urlFlag !== 'designing' && urlFlag !== 'field') {
          try { window.localStorage.setItem(SHELL_MODE_KEY, urlFlag); } catch (_) {}
        }
        return urlFlag;
      }
    } catch (_) { /* URLSearchParams can throw in weird sandbox environments */ }
    let stored = null;
    try {
      stored = window.localStorage.getItem(SHELL_MODE_KEY);
    } catch (_) { /* localStorage may be unavailable */ }
    // FM-2: on a phone the companion surface IS the app — a stored 'deployed'
    // or 'dashboard' would mount the desktop workspace into a 375px viewport.
    // An explicit `?mode=` above still wins, and an in-progress design stays
    // designing (the user is mid-edit, not walking).
    if (stored !== 'designing' && this._isPhone()) return 'field';
    if (stored && this.VALID_MODES.has(stored) && stored !== 'designing' && stored !== 'field') return stored;
    return DEFAULT_MODE;
  }

  /**
   * True when the viewport is phone-sized (FM-2). Uses matchMedia so the
   * answer tracks rotation/resize at the moment of the question; sandboxes
   * without matchMedia answer false and keep the desktop modes.
   * @returns {boolean}
   */
  _isPhone() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    try {
      return window.matchMedia(`(max-width: ${FIELD_MODE_BREAKPOINT_PX}px)`).matches === true;
    } catch (_) { return false; }
  }

  /**
   * Register a subscriber to mode changes. Returns an unsubscribe function.
   * @param {(mode: string) => void} cb
   * @returns {() => boolean} unsubscribe function
   */
  onChange(cb) {
    if (typeof cb !== 'function') {
      throw new Error('[ShellMode] callback must be a function');
    }
    this._listeners.push(cb);
    return () => {
      const i = this._listeners.indexOf(cb);
      if (i !== -1) this._listeners.splice(i, 1);
      return true;
    };
  }

  /**
   * Human-readable label for a mode (defaults to current mode).
   * English-only for P1.2; the i18n walker can replace these labels
   * via data-i18n attrs in a follow-up PR.
   * @param {string} [mode] — defaults to current mode
   * @returns {string}
   */
  label(mode) {
    const m = mode || this._currentMode;
    switch (m) {
      case 'dashboard': return '🟢 READY TO PLAN';
      case 'designing': return '🟣 DRAFT MODE';
      case 'deployed':  return '🔵 TRIP ACTIVE';
      case 'field':     return '📱 FIELD MODE';
      default: return '⚪ UNKNOWN';
    }
  }

  // ─── internal helpers ────────────────────────────────────────────────

  _applyClass(mode) {
    if (typeof document === 'undefined') return;
    const shell = document.getElementById('shell');
    if (!shell) return;
    for (const m of this.VALID_MODES) {
      shell.classList.remove(`shell-mode-${m}`);
    }
    shell.classList.add(`shell-mode-${mode}`);
  }

  /**
   * Mark `#shell-canvas` for ONE entrance animation, in the direction of the
   * change: forward (dashboard → designer → trip) enters from the right, back
   * enters from the left. The views swap the canvas by assigning innerHTML, so
   * without this marker the switch is instant and unmarked.
   *
   * The markers are removed when the animation ends (and by a timeout, for a
   * reduced-motion or animation-less environment) because a lingering
   * transform makes the canvas a containing block for any fixed child.
   */
  _markCanvasTransition(from, to) {
    if (typeof document === 'undefined') return;
    let canvas = null;
    try { canvas = document.getElementById('shell-canvas'); } catch (_) { return; }
    if (!canvas || !canvas.classList) return;
    const rank = (m) => (m === 'dashboard' ? 0 : (m === 'designing' ? 1 : 2));
    const dir = rank(to) < rank(from) ? 'shell-view-back' : 'shell-view-forward';
    const clear = () => {
      try { canvas.classList.remove('shell-view-enter', 'shell-view-forward', 'shell-view-back'); } catch (_) {}
    };
    try {
      clear();
      // Force a style flush so re-adding the class restarts the animation — a
      // second dashboard → trip move in one session must animate too.
      if (typeof canvas.getBoundingClientRect === 'function') canvas.getBoundingClientRect();
      canvas.classList.add(dir, 'shell-view-enter');
      if (typeof canvas.addEventListener === 'function') canvas.addEventListener('animationend', clear, { once: true });
    } catch (_) { return; }
    try { setTimeout(clear, 600); } catch (_) { /* no timers → the class stays, which is harmless */ }
  }

  _notify(mode) {
    for (const cb of this._listeners) {
      try { cb(mode); } catch (err) {
        // console.error is sanctioned (AGENTS §4.5 — the no-console ban covers log/debug/info only)
        console.error('[ShellMode] subscriber threw:', err);
      }
    }
  }
}

/**
 * Default singleton — `globalShellMode` is the canonical accessor.
 * Window-mirrored for legacy inline-handler compat.
 */
export const globalShellMode = new ShellMode();

if (typeof window !== 'undefined') {
  TripDialed.register('ShellMode', ShellMode);
  TripDialed.register('globalShellMode', globalShellMode);
}
