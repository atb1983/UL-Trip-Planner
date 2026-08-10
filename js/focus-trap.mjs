/**
 * js/focus-trap.mjs (canonical source — mirrored to public/js/focus-trap.mjs)
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-F a11y foundation. Class-based focus-trap utility so modals
 * can keep keyboard focus inside their bounds while open.
 *
 *   const trap = new FocusTrap(modalEl);
 *   trap.activate();
 *   ...
 *   trap.deactivate();
 *
 * Captures the previously-focused element on activate, restores it on
 * deactivate. Honors `inert`, `disabled`, `tabindex="-1"`, and hidden
 * elements (`offsetParent === null`). Tab cycles forward / Shift+Tab
 * cycles backward.
 *
 * ─── Nested-modal handling ────────────────────────────────────────────
 * Both capture-phase `keydown` and `focusin` listeners are attached to
 * `document` for the duration of the activation. With nested modals both
 * the outer + inner trap's `_onFocusIn` fire for the same focus event,
 * which would let the outer trap yank focus back from the inner trap's
 * legitimately-focused element. We solve this with a module-level
 * `_activeFocusTraps` LIFO stack: only the TOPMOST active trap responds
 * to focusin/keydown pulls. So if inner is open over outer, inner
 * participates; outer is dormant. When inner.deactivate() pops, outer
 * resumes control cleanly without losing its previously-focused
 * element.
 *
 * Why class-based (not function-based): focus traps require state
 * (previously-focused element to restore on close) AND cleanup (DOM
 * listener removal) — a class instance cleanly encapsulates both via
 * `.activate()` / `.deactivate()`, preventing memory leaks when modals
 * close. The function-based alternative would need a side-channel for
 * "the previously focused element" which is more ceremony for no gain.
 *
 * Exposed as both `export class FocusTrap` (ESM import for modern code)
 * and `window.FocusTrap` (global for inline-script callers — Phase 25
 * PR-B adoption path). Both are equivalent.
 */
const _activeFocusTraps = []; // module-level LIFO stack — topmost wins

export class FocusTrap {
  constructor(el) {
    if (!el || typeof el.querySelectorAll !== 'function') {
      throw new Error('FocusTrap requires a DOM element to trap inside');
    }
    this.el = el;
    this._previouslyFocused = null;
    this._active = false;
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onFocusIn = this._onFocusIn.bind(this);
  }

  activate() {
    if (this._active) return;
    this._active = true;
    this._previouslyFocused = (typeof document !== 'undefined') ? document.activeElement : null;
    if (typeof document === 'undefined') return;
    document.addEventListener('keydown', this._onKeyDown, true);
    document.addEventListener('focusin', this._onFocusIn, true);
    _activeFocusTraps.push(this);
    // Move focus to first focusable in the trap, or the trap itself.
    const first = FocusTrap._firstFocusable(this.el);
    if (first) first.focus();
  }

  deactivate() {
    if (!this._active) return;
    this._active = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', this._onKeyDown, true);
      document.removeEventListener('focusin', this._onFocusIn, true);
    }
    const idx = _activeFocusTraps.indexOf(this);
    if (idx !== -1) _activeFocusTraps.splice(idx, 1);
    if (this._previouslyFocused && typeof this._previouslyFocused.focus === 'function') {
      this._previouslyFocused.focus();
    }
  }

  isActive() { return this._active; }

  _onKeyDown(e) {
    if (e.key !== 'Tab') return;
    // Topmost trap only — the LIFO stack prevents the outer trap from
    // stealing Tab navigation when an inner nested modal is open.
    if (_activeFocusTraps[_activeFocusTraps.length - 1] !== this) return;
    if (!this._active || !this.el.isConnected) return;
    const focusables = FocusTrap._focusables(this.el);
    if (focusables.length === 0) {
      // No focusables inside — keep focus pinned on the trap element.
      e.preventDefault();
      if (typeof this.el.focus === 'function') this.el.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !this.el.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  _onFocusIn(e) {
    if (!this._active) return;
    // Topmost trap only — same rationale as _onKeyDown.
    if (_activeFocusTraps[_activeFocusTraps.length - 1] !== this) return;
    if (this.el.contains(e.target)) return;
    // Focus moved outside the trap (via screen-reader virtual cursor or
    // browser quirk) — pull it back to the topmost trap's first focusable.
    const first = FocusTrap._firstFocusable(this.el);
    if (first) first.focus();
  }

  static _focusables(rootEl) {
    const sel = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]):not([disabled])';
    return Array.from(rootEl.querySelectorAll(sel)).filter(el =>
      !el.hasAttribute('inert') &&
      el.offsetParent !== null
    );
  }

  static _firstFocusable(rootEl) {
    return FocusTrap._focusables(rootEl)[0];
  }
}

if (typeof window !== 'undefined') {
  window.FocusTrap = FocusTrap;
  // Diagnostic — surfaces the current stack size in DevTools so future
  // nested-modal regressions are easy to spot at a glance.
  window.__activeFocusTraps = _activeFocusTraps;
}

// Phase 25 PR-N follow-up: minimal valid inline source map (sources: ["focus-trap.mjs"], empty mappings) silences Firefox AND Chrome DevTools
// source-map-loader warnings.
// Without the inline data URI both browsers try to fetch /js/focus-trap.mjs.map (404).  Chrome
// additionally warns "Source map error: No sources are declared in this source map" when the sources array is empty. We declare focus-trap.mjs itself as the single source (empty mappings) so both browsers stay quiet. Vite/Rollup ignore the comment at build time.
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImZvY3VzLXRyYXAubWpzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiIifQ==
