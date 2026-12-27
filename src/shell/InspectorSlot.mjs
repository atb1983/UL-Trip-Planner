/**
 * InspectorSlot — P1.1 PR-N — the right-side inspector slot wrapper.
 * ================================================================
 *
 * Wraps a DOM container (`#shell-inspector` by default) with
 * open/close + setContent APIs. CSS class `inspector-open` drives
 * the visual state (width + transition); the class lives on the
 * container so existing `#shell-inspector` rules + the new
 * `.inspector-open` overrides compose cleanly.
 *
 * Why a class instead of a function?
 *  - Encapsulates the `isOpen` state so multiple callers can read it
 *    without race conditions (vs a closure that would lose state on
 *    reassignment).
 *  - Allows future variants (e.g. left inspector, fullscreen inspector)
 *    by instantiating with different slotIds — same API surface.
 *
 * The singleton `globalRightInspector` is the default-instance for
 * the 420px right-side panel defined in src/shell/chrome/Shell.html.
 * Consumers don't have to instantiate unless they need a custom slot.
 *
 * Tests: src/shell/shell.tests.js
 *  - open/close toggles isOpen + inspector-open class
 *  - setContent accepts string OR HTMLElement
 *  - setContent with invalid type throws (loud-failure contract)
 */

/** Shell-locale string lookup for the rail-sheet chrome. Prefers the shell
 *  bridge (window.globalT → TD_ATTR_BRIDGE_DICT, where the shell.* keys
 *  live); returns the English fallback when the key is absent or the
 *  bridge is unavailable (mirrors _shared-panel's t()). */
function _sheetT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      const v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* best-effort */ }
  return fallback;
}

/** Subtle skeleton drawn while a heavy panel's deferred mount runs. */
const _SHEET_LOADING_HTML = '<div class="sheet-loading" aria-hidden="true">'
  + '<span class="sheet-loading-bar is-title"></span>'
  + '<span class="sheet-loading-bar"></span>'
  + '<span class="sheet-loading-bar is-short"></span>'
  + '<span class="sheet-loading-card"></span>'
  + '<span class="sheet-loading-card is-tall"></span>'
  + '</div>';

export class InspectorSlot {
  /**
   * @param {string} [slotId='shell-inspector'] — DOM id of the slot container
   */
  constructor(slotId = 'shell-inspector') {
    this.slotId = slotId;
    this.isOpen = false;
    // P5.1 — panel registry. Maps panelId → { mount, unmount, refresh }.
    this._panels = new Map();
    this._activePanelId = null;
    // Navigation stack — drill-in mounts (opts.push) remember the current
    // panel so goBack() can restore it (e.g. SavedRoutes → Map → back).
    this._navStack = [];
    this._activeProps = null;
    // Last shell mode this sheet was told about (null until the first change).
    // Read by _isTrailMode so a mount knows whether it is on the trail.
    this._shellMode = null;
    // Close-listener registry (mirrors ShellMode.onChange). Chrome like
    // the rail subscribes so it can restore its selection state when the
    // right panel closes (e.g. highlight the Dashboard tab when no panel
    // is shown). Kept on the instance so multiple callers can subscribe
    // independently without a global event hub.
    this._closeListeners = [];
    // Deferred panel mount state (heavy panels opt in with `asyncMount: true`).
    this._sheetMountToken = 0;
    this._deferredPanelFrame = null;
    this._deferredPanelPending = false;
    this._sheetPanelEnterTimer = null;
  }

  /** @returns {HTMLElement | null} */
  get container() {
    return (typeof document !== 'undefined')
      ? document.getElementById(this.slotId)
      : null;
  }

  /**
   * Set the inspector's inner content. Accepts an HTML string OR an
   * HTMLElement / DocumentFragment.
   * @param {string | Node} htmlStringOrElement
   * @returns {boolean} — false if the container is missing
   */
  setContent(htmlStringOrElement, opts) {
    opts = opts || {};
    const c = this.container;
    if (!c) return false;
    const body = c.querySelector('.rail-sheet-body');
    if (body) {
      body.innerHTML = '';
      if (typeof htmlStringOrElement === 'string') {
        body.innerHTML = htmlStringOrElement;
      } else if (htmlStringOrElement && typeof htmlStringOrElement === 'object' && 'nodeType' in htmlStringOrElement) {
        body.appendChild(htmlStringOrElement);
      } else {
        throw new Error(
          `InspectorSlot.setContent: expected string or Node, got ${typeof htmlStringOrElement}`
        );
      }
    } else {
      c.innerHTML = '';
      if (typeof htmlStringOrElement === 'string') {
        c.innerHTML = htmlStringOrElement;
      } else if (htmlStringOrElement && typeof htmlStringOrElement === 'object' && 'nodeType' in htmlStringOrElement) {
        c.appendChild(htmlStringOrElement);
      } else {
        throw new Error(
          `InspectorSlot.setContent: expected string or Node, got ${typeof htmlStringOrElement}`
        );
      }
    }
    return true;
  }

  /** Open the inspector (adds .inspector-open class). No-op if missing. */
  open() {
    // mobile-shell-audit Phase C — focus restoration: capture the element
    // that opened the inspector so close() can return focus to it. mountPanel
    // captures earlier (before the panel mounts); this fills the gap for
    // direct open() callers. Only captured once per open/close cycle.
    if (!this._prevFocus && typeof document !== 'undefined' && document.activeElement) {
      this._prevFocus = document.activeElement;
    }
    this.isOpen = true;
    const c = this.container;
    if (c) c.classList.add('inspector-open');

    // P5.17 — Diagnostic trace: dump computed style + DOM presence AFTER
    // .inspector-open is added. Only fires when window.__tdDiagPanel is true
    // (set by ?tddiag=1 query param OR devtools). Use this to disambiguate
    // "registration succeeded but CSS hides the slot" from "registration
    // never ran". The dump also walks .rail-sheet-body.children.length —
    // crucial evidence of whether the panel's mount() wrote content.
    if (typeof console !== 'undefined' && window.__tdDiagPanel === true &&
        typeof window.getComputedStyle === 'function' && c) {
      var _diagSelf = this;
      setTimeout(function () {
        var cs = window.getComputedStyle(c);
        var wrapper = c.querySelector('.rail-sheet-wrapper');
        var ws = wrapper ? window.getComputedStyle(wrapper) : null;
        var bodyEl = c.querySelector('.rail-sheet-body');
        globalThis._Logger?.info('[Inspector.open]', {
          activePanelId: _diagSelf._activePanelId,
          containerClasses: c.className,
          containerWidth: cs.width,
          containerRight: cs.right,
          containerTransform: cs.transform,
          containerVisibility: cs.visibility,
          containerZindex: cs.zIndex,
          wrapperExists: !!wrapper,
          wrapperClasses: wrapper && wrapper.className,
          wrapperWidth: ws && ws.width,
          wrapperVisibility: ws && ws.visibility,
          wrapperTransform: ws && ws.transform,
          bodyExists: !!bodyEl,
          bodyChildCount: bodyEl && bodyEl.children.length,
          bodyFirstChildTag: bodyEl && bodyEl.firstElementChild && bodyEl.firstElementChild.tagName,
          panelRegistered: !!_diagSelf.getPanel(_diagSelf._activePanelId)
        });
      }, 100);
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      if (!this._onKeyRef) {
        this._onKeyRef = (e) => this._handleKeydown(e);
        document.addEventListener('keydown', this._onKeyRef);
      }
    }
  }

  /**
   * Close the inspector (removes .inspector-open class). No-op if missing.
   * Guarded by the active panel's `beforeShellNav` hook: a panel holding
   * unsaved work (the Map with draft waypoints) asks first, and while it does
   * the sheet stays exactly as it was — nothing is torn down before the user
   * answers.
   */
  close() {
    this._withLeaveGuard('close', () => this._closeNow());
  }

  /**
   * Unguarded close body — the actual teardown. Only the guarded entry point
   * (close) may call this.
   */
  _closeNow() {
    this.isOpen = false;
    // Closing the inspector resets navigation history.
    this._navStack = [];
    const c = this.container;
    if (c) {
      const metaEl = c.querySelector('.rail-sheet-meta');
      if (metaEl) {
        metaEl.hidden = true;
        metaEl.innerHTML = '';
        try { if (typeof metaEl.removeAttribute === 'function') metaEl.removeAttribute('data-sheet-plugin'); } catch (_) { /* minimal host */ }
      }
      c.classList.remove('inspector-open');
      const wrapper = c.querySelector('.rail-sheet-wrapper');
      if (wrapper) wrapper.classList.remove('fullscreen');
      const backBtn = c.querySelector('[data-sheet-back]');
      if (backBtn) backBtn.hidden = true;
    }

    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      if (this._onKeyRef) {
        try { document.removeEventListener('keydown', this._onKeyRef); } catch (_) {}
        this._onKeyRef = null;
      }
    }

    // P5.19 — Closing the inspector also unmounts the active panel so its
    // unmount() lifecycle (timers, document listeners, Leaflet teardown)
    // runs when the sheet is dismissed — not just when another panel
    // replaces it. Mounting always goes through mountPanel(), which
    // remounts fresh, so no caller relies on DOM surviving close().
    this.unmountCurrent();

    // A stacked sub-panel overlay (openSubPanel) lives OUTSIDE
    // .rail-sheet-body, so unmountCurrent()'s body clear cannot reach it.
    // Closing the inspector must dismiss those overlays too — otherwise a
    // sub-panel's disabled CTA (e.g. the Emergency Contact "Saving…"
    // button) stays visible over the cleared sheet. Best-effort.
    if (c) {
      const overlays = c.querySelectorAll('.insp-subpanel-overlay');
      for (let oi = 0; oi < overlays.length; oi++) {
        try { if (overlays[oi].parentNode) overlays[oi].parentNode.removeChild(overlays[oi]); } catch (_) { /* best-effort */ }
      }
    }

    // Notify close listeners (e.g. the rail) AFTER state cleanup so they
    // read a consistent post-close state. Best-effort — a throwing
    // listener must never break the close path.
    for (let i = 0; i < this._closeListeners.length; i++) {
      try { this._closeListeners[i](); } catch (_) { /* best-effort */ }
    }

    // mobile-shell-audit Phase C — focus restoration: return focus to the
    // trigger that opened the inspector (AGENTS.md §5.2). Runs AFTER panel
    // unmount + listeners so nothing else steals it. Only restores when
    // focus is currently "lost" (body or still inside the closed sheet) —
    // if the user already moved focus elsewhere (e.g. a dialog opened after
    // close), we never yank it. Best-effort and sandbox-safe.
    try {
      const prev = this._prevFocus;
      this._prevFocus = null;
      const c = this.container;
      if (prev && typeof prev.focus === 'function' && prev.isConnected !== false) {
        const ae = (typeof document !== 'undefined' && document.activeElement) || null;
        const focusInSheet = c && typeof c.contains === 'function' && ae && c.contains(ae);
        const focusLost = !ae || ae === document.body || focusInSheet;
        if (focusLost && prev !== ae) prev.focus({ preventScroll: true });
      }
    } catch (_) { /* best-effort */ }
  }

  /**
   * Subscribe to inspector close events. Mirrors ShellMode.onChange —
   * returns an unsubscribe function. Called (with no args) every time
   * close() runs, so chrome can react to "no right panel shown"
   * (e.g. the rail highlighting the Dashboard tab).
   * @param {Function} cb — invoked when the inspector closes
   * @returns {Function} unsubscribe — removes this callback
   */
  onClose(cb) {
    if (typeof cb !== 'function') {
      throw new Error('[InspectorSlot] onClose callback must be a function');
    }
    this._closeListeners.push(cb);
    return () => {
      const i = this._closeListeners.indexOf(cb);
      if (i !== -1) this._closeListeners.splice(i, 1);
      return true;
    };
  }

  /** Toggle open/close based on current isOpen state. */
  toggle() {
    // NOTE: close() now unmounts the active panel, and open() does NOT
    // remount — so toggle-to-close then toggle-to-open shows an empty
    // inspector. No caller uses toggle() today; reopen must go through
    // mountPanel(). Kept as-is to avoid a surprise footgun.
    if (this.isOpen) this.close();
    else this.open();
  }

  /**
   * Escape key event handler. Handles LIFO precedence:
   * dialog -> drawer -> exit fullscreen -> close sheet.
   */
  _handleKeydown(e) {
    if (e.key !== 'Escape') return;
    if (typeof document === 'undefined') return;

    // 1a. The event's OWNER decides first. This listener is bound lazily when
    // the inspector opens, so a dialog bound earlier (any shared modal shown
    // before the sheet) handles the SAME keypress first — by the time we run it
    // has already closed, no visible dialog is left for step 1 to see, and the
    // sheet collapsed underneath a dialog the user was merely closing. The
    // origin is still knowable after the fact: `closest()` walks a DETACHED
    // subtree too, so the overlay that owned this keypress keeps owning it.
    // The `:not()` pair repeats step 1's exclusions — the rail sheet itself is
    // a dialog, and an Escape from INSIDE it must still reach step 3/4.
    let originDialog = null;
    try {
      const t = e.target;
      if (t && typeof t.closest === 'function') {
        originDialog = t.closest('.shared-modal-overlay, .shared-modal-card, .gc-dialog-overlay, [role="dialog"]:not(#shell-inspector):not(.rail-sheet-wrapper)');
      }
    } catch (_) { originDialog = null; }
    if (originDialog) return;

    // 1. Check for modal dialogs (shared modals, warning alerts etc.)
    const activeDialog = document.querySelector('.shared-modal-card, .gc-dialog-overlay, [role="dialog"]:not(#shell-inspector):not(.rail-sheet-wrapper)');
    if (activeDialog && (activeDialog.offsetWidth > 0 || activeDialog.offsetHeight > 0)) {
      return;
    }

    // 2. Check for details drawers (gc-drawer)
    const activeDrawer = document.querySelector('.gc-drawer, #gc-drawer');
    if (activeDrawer && (activeDrawer.offsetWidth > 0 || activeDrawer.offsetHeight > 0 || activeDrawer.classList.contains('open'))) {
      return;
    }

    // 2.5. Navigation stack — if a panel was pushed (e.g. Map from
    // SavedRoutes), ESC pops back to the previous panel first. Gated to
    // the Map ⇄ SavedRoutes flow (matches the back-button visibility so
    // ESC can't silently trigger a goBack for other drill-ins).
    const cNav = this.container;
    if (cNav && this._navStack.length > 0 && this._isMapRoutesFlow()) {
      e.preventDefault();
      this.goBack();
      return;
    }

    // 3. Check if the sheet wrapper is in fullscreen mode
    const c = this.container;
    if (c) {
      const wrapper = c.querySelector('.rail-sheet-wrapper');
      if (wrapper && wrapper.classList.contains('fullscreen')) {
        e.preventDefault();
        wrapper.classList.remove('fullscreen');
        return;
      }
    }

    // 4. Otherwise, close the rail sheet
    e.preventDefault();
    this.close();
  }

  // ── P5.1 Panel registry ─────────────────────────────────────────────

  /**
   * Refresh the currently active panel with new props.
   * Calls the panel's refresh(slot, props) lifecycle hook if available.
   * Falls back to unmount + re-mount when no refresh() is defined.
   * @param {object} [props] — forwarded to refresh(slot, props)
   * @returns {boolean}
   */
  refreshActive(props) {
    if (!this._activePanelId) return false;
    const panel = this._panels.get(this._activePanelId);
    if (!panel) return false;
    const c = this.container;
    if (!c) return false;
    const body = c.querySelector('.rail-sheet-body') || c;
    if (typeof panel.refresh === 'function') {
      this._activeProps = props || null;
      try { panel.refresh(body, props); } catch (_) { /* best-effort */ }
      // A repaint restores the panel's in-body status line; move it back into
      // the bottom strip so the drawer never shows two copies of the sentence.
      try { this._applyPanelStatus(body); } catch (_) { /* best-effort */ }
      return true;
    }
    // Fallback: unmount + re-mount
    this.mountPanel(this._activePanelId, props);
    return true;
  }

  /**
   * Is this the Trip Dialer's panel id? It has shipped under two names (the
   * `TripDialerFull` widget variant and a legacy `trip-dialer` rail panel).
   * @param {string} panelId
   * @returns {boolean}
   */
  _isTripDialerPanel(panelId) {
    return panelId === 'TripDialerFull' || panelId === 'trip-dialer';
  }

  /**
   * Is the shell on the trail (the Active Trip or its phone companion)?
   * @param {string} [mode] — defaults to the live ShellMode
   * @returns {boolean}
   */
  _isTrailMode(mode) {
    // Explicit arg (a transition) → the mode this sheet was last told → the
    // live ShellMode, for a session that loaded straight into the trail and
    // never saw a transition.
    let m = mode;
    if (m == null) m = this._shellMode;
    if (m == null || m === '') {
      try { m = (typeof window !== 'undefined' && window.globalShellMode && window.globalShellMode.currentMode) || ''; } catch (_) { m = ''; }
    }
    return m === 'deployed' || m === 'field';
  }

  /**
   * Notify the active panel of a shell mode change.
   * Called by ShellMode.onChange subscribers.
   * @param {string} newMode — e.g. 'dashboard', 'designing'
   */
  _notifyModeChange(newMode) {
    // Remembered even with no panel open: mountPanel asks this sheet which mode
    // it is in (see _isTrailMode), and "no change event while the sheet was
    // closed" is exactly the case that let the Trip Dialer open on the trail.
    this._shellMode = newMode || '';
    if (!this._activePanelId) return;
    // A dashboard-only panel does not survive the move to the trail (user
    // request 2026-11-22: the Trip Dialer must never show in Active Trip mode).
    // Closing here — the ONE place shell mode reaches the sheet — covers every
    // way it could have been opened, and runs the panel's own unmount.
    if (this._isTrailMode(newMode) && this._isTripDialerPanel(this._activePanelId)) {
      try { this.close(); } catch (_) { /* best-effort */ }
      return;
    }
    const panel = this._panels.get(this._activePanelId);
    if (panel && typeof panel.onModeChange === 'function') {
      try { panel.onModeChange(newMode); } catch (_) { /* best-effort */ }
    }
  }

  /**
   * Register a panel definition.
   * @param {string} panelId — unique identifier (e.g. 'preferences')
   * @param {{ mount: Function, unmount?: Function, refresh?: Function }} panel
   */
  registerPanel(panelId, panel) {
    if (!panelId || !panel || typeof panel.mount !== 'function') {
      throw new Error('InspectorSlot.registerPanel: panelId + mount() required');
    }
    this._panels.set(panelId, panel);
  }

  /** Ensure mockup rail-sheet chrome exists inside the target container */
  _ensureSheetChrome(c) {
    if (!c || typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return null;
    }
    let body = c.querySelector('.rail-sheet-body');
    if (body) {
      // Chrome that predates the panel-owned footer (or a fixture) still gets
      // one: the strip is created here rather than only in the template below,
      // so `opts.footer` works on a host whose sheet was built earlier.
      if (!c.querySelector('.rail-sheet-meta')) {
        const meta = document.createElement('div');
        meta.className = 'rail-sheet-meta';
        meta.hidden = true;
        if (body.parentNode) body.parentNode.insertBefore(meta, body.nextSibling);
      }
      if (!c.querySelector('.rail-sheet-foot')) {
        const foot = document.createElement('div');
        foot.className = 'rail-sheet-foot';
        foot.hidden = true;
        if (body.parentNode) body.parentNode.insertBefore(foot, body.nextSibling);
      }
      return body;
    }

    c.innerHTML = `
      <div class="rail-sheet-wrapper">
        <div class="rail-sheet-backdrop" data-sheet-close="true" aria-hidden="true"></div>
        <div class="rail-sheet-panel" role="document">
          <div class="rail-sheet-head">
            <!-- ONE leading control, at the far left (user request 2026-11-26:
                 "convert this to a ← (back arrow) and move it all the way to
                 the left of rail-sheet-head (it should show first)"). It
                 replaces the ⛶ Full screen toggle: a back arrow is the
                 affordance a sheet has everywhere else, and on an already
                 expanded sheet it IS the exit (see _sheetBack). -->
            <button class="rail-sheet-back" data-sheet-back="true" aria-label="${_sheetT('shell.sheet.back', 'Back')}" title="${_sheetT('shell.sheet.back', 'Back')}">←</button>
            <div class="h">
              <span class="sheet-title-icon" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true"><path d="M9 5h6"></path><path d="M9 3h6a2 2 0 0 1 2 2v1H7V5a2 2 0 0 1 2-2z"></path><rect x="6" y="6" width="12" height="15" rx="2"></rect><path d="M9 11h6"></path><path d="M9 15h6"></path></svg></span>
              <span class="sheet-title-text"></span>
              <span class="sub sheet-title-sub"></span>
            </div>
            <div class="actions">
              <button class="rail-sheet-close" data-sheet-close="true" aria-label="${_sheetT('shell.sheet.close', 'Close')}">✕</button>
            </div>
          </div>
          <div class="rail-sheet-body"></div>
          <!-- Condensed-only status strip, filled by
               InspectorSlot._applyPanelStatus. A sibling of the body so a
               panel repaint cannot wipe it, and a sibling of the foot so a
               footer-owning panel keeps its actions in every mode. -->
          <div class="rail-sheet-meta" hidden></div>
          <!-- Panel-owned footer strip: a SIBLING below the scrollable body, so
               the actions it carries never scroll away and never overlay the
               cards. Created once with the chrome, filled by the panel that
               asks for it (the registration's footer flag) and emptied by the
               next mount. It has to be a sibling rather than content inside the
               body: this panel repaints its whole body on every store write,
               and a footer inside it would be discarded with it. -->
          <div class="rail-sheet-foot" hidden></div>

        </div>
      </div>
    `;

    // Bind close click events (backdrop + close button)
    c.querySelectorAll('[data-sheet-close]').forEach(btn => {
      btn.addEventListener('click', () => this.close());
    });

    // Bind the leading ← → _sheetBack (drill-in back, expanded-sheet exit,
    // or close — one control, one arrow, the same meaning everywhere).
    const backBtn = c.querySelector('[data-sheet-back]');
    if (backBtn) backBtn.addEventListener('click', () => this._sheetBack());

    return c.querySelector('.rail-sheet-body');
  }

  /**
   * The sheet's ONE leading control, which replaced the ⛶ toggle (user request
   * 2026-11-26: "convert this to a ← (back arrow) and move it all the way to
   * the left"). The arrow means what a back arrow means everywhere: leave the
   * thing you are in — a drill-in goes back, an expanded sheet returns to the
   * drawer it came from, and anything else closes. Keeping the expanded-sheet
   * branch is what makes removing ⛶ cost no way out: `_toggleFullscreen` still
   * runs, now from the arrow.
   */
  _sheetBack() {
    const c = this.container;
    const wrapper = c && c.querySelector('.rail-sheet-wrapper');
    if (this._navStack.length > 0) { this.backWithAnimation(); return; }
    if (wrapper && wrapper.classList && wrapper.classList.contains('fullscreen')) {
      this._toggleFullscreen(wrapper);
      return;
    }
    this.close();
  }

  /**
   * Exit an expanded sheet (the old ⛶ press), returning the surface it
   * expanded from.
   *
   * A panel registration may name its condensed card (`collapseTo`), and
   * exiting the expanded sheet mounts that card again — the Hydration &
   * Nutrition planner expands from the dashboard rail's condensed card, so
   * EXIT must not leave the full planner in the 480px drawer (user: "it should
   * only show the condensed version"). A registration without the field keeps
   * the current panel, and so does a card that is not registered on this page:
   * `mountPanel` checks the registry before it unmounts anything, so a failed
   * collapse leaves the sheet exactly as it was.
   */
  _toggleFullscreen(wrapper) {
    if (!wrapper || !wrapper.classList) return false;
    const wasFull = wrapper.classList.contains('fullscreen');
    // If clicking fullscreen from the hydration condensed card, open the full meal planner panel
    if (!wasFull) {
      try {
        var cur = this._activePanelId;
        if (cur === 'hydration-and-nutrition-card') {
          wrapper.classList.add('fullscreen');
          try {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('hydration-and-nutrition', null, { fullscreen: true });
            } else {
              this.mountPanel('hydration-and-nutrition', null, { fullscreen: true });
            }
          } catch (_) {}
          return true;
        }
      } catch (_) { /* fall through */ }
    }
    wrapper.classList.toggle('fullscreen');
    if (!wasFull || !this._collapseTo || this._collapseTo === this._activePanelId) return true;
    const target = this._collapseTo;
    this._collapseTo = null;
    try { this.mountPanel(target); } catch (_) { /* keep the panel on screen */ }
    return true;
  }

  /**
   * Mount a registered panel into the inspector slot.
   * Unmounts the current panel first (if any).
   * @param {string} panelId
   * @param {object} [props] — forwarded to mount(slotEl, props)
   * @returns {boolean} — false if panelId not registered or container missing
   */
  mountPanel(panelId, props, opts) {
    if (panelId === 'history') panelId = 'trip-history';
    if (panelId === 'gear') panelId = 'gear-closet';
    // Plugin-owned panels must respect the same effective dependency gate
    // as the rail and widget gallery. Resolve ownership from the canonical
    // catalog surface map; Saved Routes remains independently persisted,
    // while Map is enforced through its declared dependency.
    //
    // set-location is the home-base ENTRY POINT and always opens: its picker
    // degrades gracefully when the IP Geolocation / Weather extensions are
    // disabled (reverse-lookup off + an Enable deep-link), so blocking the
    // panel would leave the topbar location badge dead-ended (user request:
    // clicking the badge must show the right panel, not a warning toast).
    var ALWAYS_MOUNTABLE_PANELS = { 'set-location': true };
    if (typeof window !== 'undefined' &&
        typeof window.globalGetPluginForPanel === 'function' &&
        typeof window.globalIsPluginEnabled === 'function') {
      const owner = window.globalGetPluginForPanel(panelId);
      if (owner && !ALWAYS_MOUNTABLE_PANELS[panelId] && !window.globalIsPluginEnabled(owner.id)) {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(owner.label + ' is currently unavailable because its extension is disabled.', 'warning');
        }
        return false;
      }
    }
    // The Trip Dialer is a DASHBOARD panel. On the trail the Active Trip view is
    // the surface that states the trip, so the sheet refuses to become it
    // (user request 2026-12-06: "never show the trip dialer right panel if we
    // are in the active trip"). `_notifyModeChange` closes the sheet when the
    // mode MOVES onto the trail; this refuses the MOUNT when the sheet is
    // opened while already there — and every doorway (a rail tab,
    // globalShowPanel, a widget's ⛶, a card tap) arrives through here, so the
    // rule cannot be routed around. Checked before the focus capture so a
    // refused open never steals or restores focus.
    if (this._isTripDialerPanel(panelId) && this._isTrailMode()) {
      return false;
    }
    // mobile-shell-audit Phase C — focus restoration: remember the trigger
    // element on the FIRST open only (panel switches keep the original
    // trigger), captured before the panel mounts (mounts may move focus).
    if (!this.isOpen) {
      this._prevFocus = (typeof document !== 'undefined' && document.activeElement) || null;
    }
    const panel = this._panels.get(panelId);
    if (!panel) {
      console.warn('[InspectorSlot] mountPanel("' + panelId + '") — panel not registered. Registered panels:', Array.from(this._panels.keys()).join(', '));
      return false;
    }
    const c = this.container;
    if (!c) {
      console.warn('[InspectorSlot] mountPanel("' + panelId + '") — container #' + this.slotId + ' not found in DOM');
      return false;
    }
    // ── Navigation stack ──
    // Drill-in mounts (opts.push, e.g. SavedRoutes → Map) remember the
    // current panel so goBack() can restore it. Plain mounts (rail tabs,
    // globalShowPanel) are top-level navigation → reset the stack.
    if (opts && opts.push && this._activePanelId && this._activePanelId !== panelId) {
      const stackWrapper = c.querySelector('.rail-sheet-wrapper');
      this._navStack.push({
        panelId: this._activePanelId,
        props: this._activeProps,
        // The name the user JUST read in this sheet's header. The ← button names
        // the surface it returns to, and building that name from the raw id
        // produced "← TripRouteFull" (user report 2026-11-27) — a panel the
        // header itself calls "Trip Route". One vocabulary, taken from the
        // header rather than re-invented here.
        title: (function (el) { return el ? String(el.textContent || '').trim() : ''; })(
          c.querySelector('.sheet-title-text')),
        fullscreen: !!(stackWrapper && stackWrapper.classList.contains('fullscreen'))
      });
    } else if (!this._navBacking) {
      this._navStack = [];
    }
    this._activeProps = props || null;
    // The condensed surface this mount would return to when the sheet leaves
    // fullscreen. Read from the panel's own registration, so EVERY doorway into
    // the planner (globalShowPanel, the widgets' meal-plan button, a rail tab)
    // gets the same collapse instead of each caller having to pass it. A
    // drill-in keeps the panel it pushed from, so `opts.push` opts out.
    this._collapseTo = null;
    if (!(opts && opts.push)) {
      let registration = null;
      try { registration = this.getPanel(panelId); } catch (_) { registration = null; }
      if (registration && typeof registration.collapseTo === 'string' && registration.collapseTo !== panelId) {
        this._collapseTo = registration.collapseTo;
      }
    }
    // Unmount current panel first (clears container + calls unmount lifecycle).
    this.unmountCurrent();

    const body = this._ensureSheetChrome(c);

    // Apply header details + stable sheet id + reset fullscreen
    if (body && c) {
      const wrapper = c.querySelector('.rail-sheet-wrapper');
      if (wrapper) {
        // Drill-in (push) preserves the current fullscreen state so a full
        // SavedRoutes opens the Map full too; top-level nav collapses.
        if (!(opts && opts.push) && !this._navBacking) wrapper.classList.remove('fullscreen');
        // Force-fullscreen drill-ins (e.g. the designer's route-edit ✎ opens
        // the Map full directly with the loaded route). goBack() still
        // restores the pre-push state captured on the nav stack.
        if (opts && opts.fullscreen) wrapper.classList.add('fullscreen');
        wrapper.id = 'sheet-' + panelId;
      }

      const iconEl = c.querySelector('.sheet-title-icon');
      const textEl = c.querySelector('.sheet-title-text');
      const subEl = c.querySelector('.sheet-title-sub');

      const _ulIcons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
      const _svgIcon = function (name, fallback) {
        if (name && _ulIcons[name]) return _ulIcons[name];
        return fallback || '📋';
      };
      const ICONS = {
        preferences: _svgIcon('svgSettings', '⚙️'),
        favourites: '⭐', crew: _svgIcon('svgUser', '👥'),
        celestial: _svgIcon('svgMoon', '🌌'), lunar: _svgIcon('svgMoon', '🌙'), 'trip-history': _svgIcon('svgClock', '📜'),
        widgets: _svgIcon('svgLayers', '🧩'), 'gear-optimizer': _svgIcon('svgScale', '⚖️'),
        'gear-closet': _svgIcon('svgBox', '📦'), discovery: _svgIcon('svgCompass', '🧭'), skytime: _svgIcon('svgSunrise', '🌇'),
        // Same mark as the panel's own hero tile, so the sheet chrome and the
        // banner do not disagree about what this surface is.
        // 🍽️ — food, legible at rail size (the same mark the rail tab uses).
        'hydration-and-nutrition': _svgIcon('svgMeal', '🍽️'),
        // Same surface, condensed body: the dashboard rail's card wears the
        // same mark as the planner it opens.
        'hydration-and-nutrition-card': _svgIcon('svgMeal', '🍽️'),
        profile: _svgIcon('svgUser', '👤'), 'set-location': _svgIcon('svgPin', '📍'),
        'saved-routes': _svgIcon('svgRoute', '🗺️'),
        'place-details': _svgIcon('svgPin', '📍'),
        'font-size': '🔤', language: '🌐', 'color-tint': '🎨',
        'space-invaders': _svgIcon('svgRocket', '👾'),
        'notification-feed': _svgIcon('svgBell', '🔔'),
        'notifications-config': _svgIcon('svgBell', '🔔'),
        // One surface, one mark: the Travel Helper panel wears the same 🆘 its
        // rail tab and its Extensions card do. Its widget's inspector head is
        // gone (`TravelHelperFull` retired 2026-10-17 with the card). `TipsFull`
        // stays 💡 — that is the Travel Tips plugin, a different feature.
        'travelHelper': _svgIcon('svgAlert', '🆘'),
        'TipsFull': _svgIcon('svgSparkle', '💡'),
        'TrailTipsFull': _svgIcon('svgSparkle', '💡'),
        'PitchFull': _svgIcon('svgCamp', '⛺'),
        'pitch-guide': _svgIcon('svgCamp', '⛺'),
        'TripRouteFull': _svgIcon('svgRoute', '🗺️'),
      };

      // Friendly display titles for panels whose raw id is an internal
      // WidgetRegistry name. Falls back to the prettified panelId.
      const TITLES = {
        'TipsFull': "Today's Tips",
        'TrailTipsFull': 'Trail Tips',
        'WidgetsPanel': 'Widget Gallery',
        'preferences': 'Preferences',
        'space-invaders': 'Space Invaders',
        'notification-feed': 'Notification feed',
        'notifications-config': 'Notification settings',
        // Canonical short name (user request): the rail + panel headers
        // already say "Routes"; the sheet head must match, not echo the
        // legacy "Saved routes" wording.
        'saved-routes': 'Routes',
        // User request: the score full panel (opened via the dashboard
        // widget's expand) must read "Trip Score", not the raw registry
        // name "ScoreFull" (the panel head already says Trip Score).
        'ScoreFull': 'Trip Score',
        // Trip Dialer full panel (opened via the Active Trip dashboard
        // widget's expand) — matches the panel head title.
        'TripDialerFull': 'Trip Dialer',
        // WeatherTimeline full panel (opened via the dashboard widget's
        // expand) — matches the widget title, not the raw registry name.
        'WeatherTimelineFull': 'Timeline',
        // Read-only place panel (opened by the Active Trip's home-base
        // card) — the raw id would read "Place details".
        'place-details': 'Location Details',
        // Trip Route full panel (opened by the Active Trip card's whole-card
        // tap) — the prettifier would otherwise read "Trip Route Full".
        'TripRouteFull': 'Trip Route',
        // Forecast full panel (opened from the Forecast card) — the
        // prettifier would otherwise read "Forecast Full"; the dict key
        // 'shell.sheet.title.ForecastFull' carries the translated label.
        'ForecastFull': 'Forecast Detail',
        // Insights full panel (opened from the Insights widget) — the
        // prettifier would otherwise read "Insights Full".
        'InsightsFull': 'Trip Insights & Warnings',
        // My Notes full panel (opened from the widget's ⛶) — the prettifier
        // would read "Notes Full"; the widget's own title is "My Notes".
        'NotesFull': 'My Notes',
        // Hydration & Nutrition full planner (opened from the widget's ⛶) —
        // the prettifier would read "Hydration Tracker Full", the raw
        // registry id with the "Full" suffix showing. Matches the card title.
        'HydrationTrackerFull': 'Hydration & Nutrition',
        // The dashboard rail's condensed card: the prettifier would read
        // "Hydration And Nutrition Card" — the panel it stands in for is named
        // "Hydration & Nutrition" everywhere else.
        'hydration-and-nutrition-card': 'Hydration & Nutrition',
      };
      // Prettify: keep the raw registry names from leaking. Splits
      // camelCase so FullWidget bridges read "Weather Full" / "Insights
      // Full" instead of "WeatherFull"/"InsightsFull".

      if (iconEl) {
        // Resolve the brand SVG for this panel: direct panel/plugin id match,
        // then the owning plugin's id (covers full-widget panels whose id is
        // e.g. ForecastFull but whose pluginId is 'weather'/'tripDialer'/…).
        var _panelSvg = null;
        var _pMap = (typeof window !== 'undefined' && window.__PANEL_ICON_SVG) || null;
        var _wMap = (typeof window !== 'undefined' && window.__WIDGET_PLUGIN_SVG) || null;
        var _widMap = (typeof window !== 'undefined' && window.__WIDGET_ICON_SVG) || null;
        if (_widMap && _widMap[panelId]) {
          _panelSvg = _widMap[panelId];
        } else if (_pMap && _pMap[panelId]) {
          _panelSvg = _pMap[panelId];
        } else {
          var _wr = (typeof window !== 'undefined' && window.WidgetRegistry) ? window.WidgetRegistry : null;
          var _pid = null;
          if (_wr && typeof _wr.getMeta === 'function') {
            var _m = _wr.getMeta(panelId) || _wr.getMeta(panelId.charAt(0).toUpperCase() + panelId.slice(1));
            _pid = _m && _m.pluginId;
          }
          if (_pid) {
            if (_pMap && _pMap[_pid]) _panelSvg = _pMap[_pid];
            else if (_wMap && _wMap[_pid]) _panelSvg = _wMap[_pid];
          }
        }
        if (panelId === 'TripDialerFull' || panelId === 'trip-dialer') {
          iconEl.textContent = '🤖';
        } else if (_panelSvg) {
          iconEl.innerHTML = '<img class="sheet-title-icon-img" src="' + _panelSvg.replace(/ /g, '%20') + '" alt="" aria-hidden="true" draggable="false">';
        } else {
          var _iconVal = ICONS[panelId]
            || (function () {
              var wr = (typeof window !== 'undefined' && window.WidgetRegistry) ? window.WidgetRegistry : null;
              if (!wr || typeof wr.getMeta !== 'function') return null;
              // Try exact match first, then title-case (WidgetCatalogue uses PascalCase keys)
              var meta = wr.getMeta(panelId);
              if (!meta || !meta.icon) {
                meta = wr.getMeta(panelId.charAt(0).toUpperCase() + panelId.slice(1));
              }
              return (meta && meta.icon) ? meta.icon : null;
            })()
            || _svgIcon('svgClipboard', '📋');
          if (typeof _iconVal === 'string' && /^\s*<svg[\s>]/i.test(_iconVal)) {
            iconEl.innerHTML = _iconVal;
          } else {
            iconEl.textContent = _iconVal;
          }
        }
      }

      if (textEl) {
        var _sheetTitleKey = 'shell.sheet.title.' + panelId;
        var _sheetTitleFallback = TITLES[panelId]
          || panelId.charAt(0).toUpperCase() + panelId.slice(1).replace(/-/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
        if (panelId === 'notification-feed') {
          _sheetTitleFallback = _sheetT('notif.feed.title', _sheetTitleFallback);
        }
        textEl.textContent = _sheetT(_sheetTitleKey, _sheetTitleFallback);
      }
      if (subEl) subEl.textContent = props && props.designingContext ? 'Designing' : '';

    }

    // ── Panel-owned footer strip ──
    // A registration may declare `footer: true` (the Hydration & Nutrition
    // planner does). The strip is a sibling BELOW the scrollable body, so its
    // actions are always visible and never overlay the cards — and it is handed
    // to the panel as `props.footerEl` so the panel can repaint it on its own
    // terms. A one-off HTML string at mount would go stale on the first store
    // write, because this panel rebuilds its body (and any footer inside it) on
    // every repaint.
    let panelProps = props;
    const footEl = c.querySelector('.rail-sheet-foot');
    if (footEl) {
      let wantsFoot = false;
      try {
        const reg = this.getPanel(panelId);
        wantsFoot = !!(reg && reg.footer);
      } catch (_) { wantsFoot = false; }
      footEl.innerHTML = '';
      // A registration that asks for the strip gets it in EVERY mode. The
      // hydration planner used to be an exception here: the dashboard hid its
      // strip "so the dashboard's own chrome owns the bottom edge", which left
      // the panel painting its confirm control into a hidden element — the
      // planner had no footer, and therefore no way to confirm the meals,
      // anywhere (user report, twice: "the panel footer is missing, so I cannot
      // confirm the meals"). The strip is not chrome: it is where a panel's own
      // actions live, so `footer: true` means the same thing on every surface
      // that panel opens on.
      if (wantsFoot) {
        footEl.hidden = false;
        panelProps = Object.assign({}, (props && typeof props === 'object') ? props : {});
        panelProps.footerEl = footEl;
      } else {
        // A strip left over from the last panel would offer that panel's
        // buttons over a surface that no longer exists.
        footEl.hidden = true;
      }
    }

    const mountTarget = body || c;
    // A heavy panel opts in with `asyncMount: true`: the sheet opens at once
    // over a subtle placeholder and the panel's own mount runs next frame.
    // The placeholder holds the layout so content fades in once, in place,
    // instead of the drawer flashing empty and snapping to size later.
    if (panel.asyncMount === true && body &&
        typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      this._beginDeferredPanelMount(panelId, panel, body, panelProps, c);
      return true;
    }
    panel.mount(mountTarget, panelProps);
    // Move the panel's own status line ("available offline", "local
    // summary") into the sheet's bottom strip so the body is only content.
    this._applyPanelStatus(body);
    this._activePanelId = panelId;
    this.open();
    this._syncBackButton(c);
    this._markPanelEntered(body);
    return true;
  }

  /**
   * Open the sheet over a placeholder, then run the heavy panel's mount on
   * the next animation frame. A newer mount, close, or unmount cancels the
   * pending frame via `_sheetMountToken`.
   */
  _beginDeferredPanelMount(panelId, panel, body, panelProps, c) {
    const token = (this._sheetMountToken || 0) + 1;
    this._sheetMountToken = token;
    this._activePanelId = panelId;
    this._deferredPanelPending = true;
    try { body.innerHTML = _SHEET_LOADING_HTML; } catch (_) {}
    try { body.setAttribute('aria-busy', 'true'); } catch (_) {}
    try { body.classList.remove('sheet-panel-entered'); } catch (_) {}
    this.open();
    this._syncBackButton(c);
    this._deferredPanelFrame = window.requestAnimationFrame(() => {
      this._deferredPanelFrame = null;
      if (this._sheetMountToken !== token || this._activePanelId !== panelId) return;
      this._deferredPanelPending = false;
      if (this.container !== c) return;
      const currentBody = (c.querySelector && c.querySelector('.rail-sheet-body')) || body;
      try { currentBody.removeAttribute('aria-busy'); } catch (_) {}
      try {
        panel.mount(currentBody, panelProps);
      } catch (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[InspectorSlot] deferred mount "' + panelId + '" threw:', err && err.message);
        }
      }
      this._applyPanelStatus(currentBody);
      this._syncBackButton(c);
      this._markPanelEntered(currentBody);
    });
  }

  /** One-shot fade on the panel content after a mount (sync or deferred). */
  _markPanelEntered(body) {
    if (!body || !body.classList || typeof body.classList.add !== 'function') return;
    if (this._sheetPanelEnterTimer) {
      clearTimeout(this._sheetPanelEnterTimer);
      this._sheetPanelEnterTimer = null;
    }
    try {
      body.classList.remove('sheet-panel-entered');
      body.classList.add('sheet-panel-entered');
    } catch (_) { return; }
    if (typeof setTimeout === 'function') {
      this._sheetPanelEnterTimer = setTimeout(() => {
        this._sheetPanelEnterTimer = null;
        try { body.classList.remove('sheet-panel-entered'); } catch (_) {}
      }, 320);
    }
  }

  /** Cancel any pending deferred mount / entrance timer (teardown/close). */
  _cancelDeferredPanelMount() {
    this._sheetMountToken = (this._sheetMountToken || 0) + 1;
    this._deferredPanelPending = false;
    if (this._deferredPanelFrame && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      try { window.cancelAnimationFrame(this._deferredPanelFrame); } catch (_) {}
      this._deferredPanelFrame = null;
    }
    if (this._sheetPanelEnterTimer) {
      clearTimeout(this._sheetPanelEnterTimer);
      this._sheetPanelEnterTimer = null;
    }
  }

  /**
   * Lift a panel's own status line into the sheet's bottom meta strip.
   *
   * Panels render "available offline / local summary / cached" inside their
   * body, where it reads as a second bar above the content. The strip is a
   * sibling of the scrollable body, so the line survives the body rewrites
   * async Full widgets perform when their RPC resolves. Only a panel that HAS
   * a condensed pane is touched — a single-surface panel (the meal planner)
   * keeps its status in its own body — and a panel with nothing to announce
   * leaves the strip hidden.
   */
  _applyPanelStatus(body) {
    if (!body || typeof document === 'undefined' ||
        typeof document.createElement !== 'function') return;
    // The strip is a SIBLING of the scrollable body, not a child: many
    // panels render a loading shell first, then REPLACE the body's
    // innerHTML when their RPC resolves. A strip inside the body would be
    // wiped by that rewrite; the sibling survives every repaint.
    const c = this.container;
    const metaEl = c && c.querySelector && c.querySelector('.rail-sheet-meta');


    // The digest's own status line ("available offline / local summary") moves
    // into the same strip: the bottom edge is where the sheet already says
    // what it is, so a second bar at the top of a 420px drawer is noise. Only
    // a panel that HAS a condensed pane is touched — a single-surface panel
    // (the meal planner) keeps its status inside its body.
    let statusText = '';
    if (body && body.querySelector && body.querySelector('.sheet-condensed')) {
      const statusEl = body.querySelector(
        '.sheet-condensed [role="status"][aria-live], .sheet-condensed .panel-data-status, .sheet-condensed [class$="-data-status"]'
      );
      if (statusEl && !(statusEl.classList && statusEl.classList.contains('sr-only'))) {
        statusText = (statusEl.textContent || '').trim();
        if (statusEl.parentNode) statusEl.parentNode.removeChild(statusEl);
      }
    }

    // No meta node (a test fixture or a pre-chrome mount): the status line
    // simply stays in the panel body, where the panel put it.
    if (!metaEl) return;

    metaEl.innerHTML = '';
    try {
      if (typeof metaEl.removeAttribute === 'function') metaEl.removeAttribute('data-sheet-plugin');
    } catch (_) { /* minimal host */ }
    if (!statusText) {
      metaEl.hidden = true;
      return;
    }

    // Plain status text, not a control: the strip used to double as a plugin
    // settings shortcut, and with the credit gone there is nothing left for a
    // button to name.
    const st = document.createElement('span');
    st.className = 'sheet-meta-status';
    // ONE live region: the panel's own node was removed above, so the
    // announcement still happens, exactly once.
    st.setAttribute('role', 'status');
    st.setAttribute('aria-live', 'polite');
    st.textContent = statusText;
    metaEl.appendChild(st);
    metaEl.hidden = false;
  }

  /**
   * Run a navigation action now, or only once the active panel allows it.
   *
   * A panel that can lose work while it is being left exposes an optional
   * `beforeShellNav(intent, proceed)` hook (MapPanel's unsaved-route guard):
   * the slot hands it a one-shot `proceed` and does NOTHING until the user
   * has answered the panel's own confirmation. The guard therefore runs
   * BEFORE any chrome state changes or animation — playing the sheet's
   * back-nav slide and only then asking "discard changes?" read as a back
   * navigation the app took and then undid (user report), and a cancelled
   * guard animated the sheet away and back for nothing.
   *
   * Panels with no hook (and every stubbed panel in tests) run the action
   * immediately and synchronously, so callers keep their old behaviour.
   *
   * @param {'back'|'close'} intent — what is about to happen to the sheet
   * @param {Function} action — the unguarded navigation step
   * @returns {boolean} — true when `action` ran synchronously
   */
  _withLeaveGuard(intent, action) {
    const panel = this._activePanelId ? this._panels.get(this._activePanelId) : null;
    const guard = (panel && typeof panel.beforeShellNav === 'function') ? panel.beforeShellNav : null;
    if (!guard) {
      action();
      return true;
    }
    let ran = false;
    const proceed = () => {
      if (ran) return;  // one-shot: a guard calling back twice must not navigate twice
      ran = true;
      action();
    };
    try {
      guard(intent, proceed);
    } catch (_) {
      // A throwing guard must never trap the user inside the sheet.
      proceed();
    }
    return ran;
  }

  /**
   * Back-button click path: slide the sheet out right (back-nav cue), then
   * restore the previous panel and slide back in. Falls back to a plain
   * goBack() when there's nothing to animate (reduced motion, no panel).
   */
  backWithAnimation() {
    const c = this.container;
    const panel = c && c.querySelector('.rail-sheet-panel');
    const reduceMotion = (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!panel || reduceMotion || this._navStack.length === 0) {
      this.goBack();
      return;
    }
    // The leave guard runs BEFORE the slide (see _withLeaveGuard): the sheet
    // holds still until the active panel's guard says the user may leave.
    this._withLeaveGuard('back', () => {
      const self = this;
      panel.classList.add('sheet-back-nav');
      // Wait out the 0.3s slide (matches the .rail-sheet-panel transition)
      // so the content swap happens off-screen, then slide the restored
      // panel back in by removing the class.
      setTimeout(function () {
        try {
          self._goBackNow();
        } finally {
          panel.classList.remove('sheet-back-nav');
        }
      }, 300);
    });
  }

  /**
   * Restore the previously-mounted panel (LIFO navigation stack).
   * Optional extraProps are merged over the remembered props (e.g.
   * { routeId } after a save) so the restored panel can re-select context.
   * Guarded by the active panel's `beforeShellNav` hook — a panel holding
   * unsaved work answers first, and false is returned while it waits.
   * @param {object} [extraProps]
   * @returns {boolean} — false if there's nothing to go back to (or the
   *   active panel's guard is still asking the user)
   */
  goBack(extraProps) {
    let restored = false;
    const ran = this._withLeaveGuard('back', () => { restored = this._goBackNow(extraProps); });
    return ran ? restored : false;
  }

  /**
   * Unguarded goBack body — the actual stack pop + re-mount. Only the guarded
   * entry points (goBack, backWithAnimation) may call this.
   * @param {object} [extraProps]
   * @returns {boolean} — false if there's nothing to go back to
   */
  _goBackNow(extraProps) {
    const c = this.container;
    if (!c) return false;
    const prev = this._navStack.pop();
    if (!prev) return false;
    // Restore the sheet's fullscreen state captured when the panel was pushed.
    const wrapper = c.querySelector('.rail-sheet-wrapper');
    if (wrapper) {
      if (prev.fullscreen) wrapper.classList.add('fullscreen');
      else wrapper.classList.remove('fullscreen');
    }
    const base = prev.props && typeof prev.props === 'object' ? prev.props : null;
    let props = base;
    if (extraProps && typeof extraProps === 'object') {
      props = Object.assign({}, base ? base : {}, extraProps);
    }
    // Re-mount without touching the stack (no push, no reset).
    this._navBacking = true;
    try { this.mountPanel(prev.panelId, props); }
    finally { this._navBacking = false; }
    return true;
  }

  /** @returns {boolean} — true when a previous panel can be restored. */
  canGoBack() {
    return this._navStack.length > 0;
  }

  /** Human-readable back-button label, e.g. 'Back to Routes'. */
  getBackLabel() {
    const top = this._navStack[this._navStack.length - 1];
    if (!top) return '';
    const raw = top.panelId;
    if (raw === 'saved-routes') return _sheetT('shell.sheet.backTo', 'Back to {name}').replace('{name}', _sheetT('shell.sheet.title.saved-routes', 'Routes'));
    if (raw === 'map') return _sheetT('shell.sheet.backTo', 'Back to {name}').replace('{name}', _sheetT('shell.sheet.title.map', 'Builder'));
    return _sheetT('shell.sheet.backTo', 'Back to {name}').replace('{name}', this._backName(top));
  }

  /** The returning surface's name, as its own header named it. Falls back to a
   *  prettified id for a stack entry recorded before this field existed, and
   *  splits camelCase + drops a trailing "Full" so even that reads as words. */
  _backName(top) {
    const titled = top && top.title ? String(top.title) : '';
    if (titled) return titled;
    return String((top && top.panelId) || '')
      .replace(/[-_]+/g, ' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/\s*full$/i, '')
      .replace(/\b\w/g, function (ch) { return ch.toUpperCase(); })
      .trim();
  }

  /** Visible back-button text — "← Routes" / "← Builder" (i18n'd). The full
   *  "Back to …" phrasing stays on title/aria-label via getBackLabel. */
  _backDestination() {
    const top = this._navStack[this._navStack.length - 1];
    if (!top) return '';
    if (top.panelId === 'saved-routes') return _sheetT('shell.sheet.backToRoutes', '← Routes');
    if (top.panelId === 'map') return _sheetT('shell.sheet.backToBuilder', '← Builder');
    return _sheetT('shell.sheet.backToShort', '← {name}').replace('{name}', this._backName(top));
  }

  /**
   * True when the active stack is the Routes ⇄ Builder drill-in flow
   * (SavedRoutes → Map via Edit/New Route, or Map → SavedRoutes after
   * saving). Other drill-ins (if any) never surface the back button.
   */
  _isMapRoutesFlow() {
    if (this._navStack.length === 0) return false;
    const cur = this._activePanelId;
    if (cur !== 'map' && cur !== 'saved-routes') return false;
    const top = this._navStack[this._navStack.length - 1];
    if (!top) return false;
    return top.panelId === 'map' || top.panelId === 'saved-routes';
  }

  /**
   * The leading ← is ALWAYS the sheet's first control (user request
   * 2026-11-26): it names its drill-in destination when there is one
   * ("← Routes"), and is a bare arrow otherwise, where it exits an expanded
   * sheet or closes the drawer (see `_sheetBack`).
   */
  _syncBackButton(c) {
    if (!c) return;
    const btn = c.querySelector('[data-sheet-back]');
    if (!btn) return;
    const hasBack = this._navStack.length > 0;
    const dest = hasBack ? this._backDestination() : '';
    const label = hasBack ? this.getBackLabel() : '';
    btn.hidden = false;
    btn.textContent = dest || '←';
    const aria = label || _sheetT('shell.sheet.back', 'Back');
    btn.title = aria;
    btn.setAttribute('aria-label', aria);
  }

  /**
   * Unmount the currently active panel (if any).
   * Calls the panel's unmount() lifecycle hook, then clears the container.
   */
  unmountCurrent() {
    // A deferred panel has not run its mount yet — cancel that frame and do
    // not call unmount() on a panel that never mounted.
    const wasPending = this._deferredPanelPending === true;
    this._cancelDeferredPanelMount();
    if (this._activePanelId && !wasPending) {
      const panel = this._panels.get(this._activePanelId);
      if (panel && typeof panel.unmount === 'function') {
        try { panel.unmount(); } catch (_) { /* best-effort */ }
      }
    }
    this._activePanelId = null;
    const c = this.container;
    if (c) {
      const body = c.querySelector('.rail-sheet-body');
      if (body) {
        try {
          body.removeAttribute('aria-busy');
          body.classList.remove('sheet-panel-entered');
        } catch (_) {}
        body.innerHTML = '';
      } else {
        c.innerHTML = '';
      }
      // The panel-owned footer goes with the panel: its buttons are wired by the
      // panel that wrote them, so leaving them behind would leave live-looking
      // controls for a surface that has been torn down.
      const foot = c.querySelector('.rail-sheet-foot');
      if (foot) {
        foot.innerHTML = '';
        foot.hidden = true;
      }
    }
  }

  /** @returns {string|null} the active panel id, or null */
  get activePanelId() {
    return this._activePanelId;
  }

  /**
   * Look up a registered panel by id (public API — avoids reaching into _panels).
   * @param {string} panelId
   * @returns {{ mount: Function, unmount?: Function, refresh?: Function, getContent?: Function } | null}
   */
  getPanel(panelId) {
    return this._panels.get(panelId) || null;
  }

  /**
   * Self-registration helper used by sidecar .mjs panels (Celestial, Widgets,
   * any future `src/panels/*.mjs`). The canonical pattern is:
   *
   *   globalRightInspector.registerIfReady('widgets', function () { return window.WidgetPanel; });
   *
   * Handles three concerns the sidecar files would otherwise reimplement:
   *   1. Wait for `globalRightInspector` to be on `window` (load-order race
   *      safe — the panels' IIFE-include order vs the InspectorSlot module
   *      include order isn't guaranteed).
   *   2. Idempotent: skip if a registration already covers this panelId.
   *   3. `panelLoader()` may return null on first call (the panel IIFE that
   *      assigns `window.WidgetPanel` may not have run yet). Resolves by
   *      re-running the loader on the next DOMContentLoaded tick (or
   *      synchronously if the document is already past the loading phase).
   *
   * @param {string} panelId
   * @param {() => { mount: Function, ... } | null} [panelLoader] — lazy
   *   panel-object resolver. Used when the panel object itself is attached
   *   to `window` by another IIFE that may not have run yet.
   */
  registerIfReady(panelId, panelLoader) {
    if (!panelId) return;
    var self = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (self !== this || typeof this.registerPanel !== 'function') {
      // InspectorSlot not on window yet (load-order race). Schedule a retry
      // on the next loading→interactive handoff if the document is still
      // parsing; otherwise invoke immediately so we don't lose the tick.
      if (typeof document === 'undefined') return;
      var retrySelf = function () {
        if (window.globalRightInspector && typeof window.globalRightInspector.registerIfReady === 'function') {
          window.globalRightInspector.registerIfReady(panelId, panelLoader);
        }
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', retrySelf);
      } else {
        retrySelf();
      }
      return;
    }
    // Idempotent guard: if some other path already registered, leave it.
    if (typeof this.getPanel === 'function' && this.getPanel(panelId)) return;

    var panel = typeof panelLoader === 'function' ? panelLoader() : panelLoader;
    if (!panel || typeof panel.mount !== 'function') {
      // Panel object not ready (e.g. `window.WidgetPanel` not yet assigned).
      // Re-run the loader on the next tick.
      if (typeof document === 'undefined') return;
      var retryPanel = function () {
        if (window.globalRightInspector && typeof window.globalRightInspector.registerIfReady === 'function') {
          window.globalRightInspector.registerIfReady(panelId, panelLoader);
        }
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', retryPanel);
      } else {
        retryPanel();
      }
      return;
    }
    this.registerPanel(panelId, panel);
  }

  /**
   * Open a registered panel as a NESTED sub-panel OVER the currently-mounted
   * inspector sheet (e.g. Preferences). The inspector slot only holds one
   * primary sheet at a time, so this renders the panel into a second, stacked
   * .rail-sheet-wrapper-like overlay that covers the base sheet. Closing the
   * sub-panel reveals the sheet beneath — both stay "mounted" at once, which
   * matches the shell model where a full panel (Preferences) and a right
   * config panel coexist.
   *
   * Reusable across the app: any caller with a registered panel id can open it
   * this way (Preferences "Configure" buttons, plugin tiles, quick actions).
   *
   * By default closing the sub-panel reveals the sheet beneath. A caller that
   * opened the sub-panel AS the whole point of the sheet — a card handing over
   * an event, say — can pass `closeParent: true` so that one close ends it.
   * That flag is honoured here rather than by the caller because the inspector
   * builds the overlay and wires its own ✕ and Escape to its own `close()`; a
   * panel asking from the outside cannot reach it. The Celestial Outlook
   * tapped-detail did try, setting a flag on one element and reading it back
   * from another carrying `[data-panel-id="celestial"]` — an attribute that
   * exists nowhere in the inspector DOM (the sheet is named `#sheet-<panelId>`),
   * so the lookup could never match, and the detail's ✕ never consulted the
   * panel's code at all. The user closed the detail, then the condensed panel
   * behind it. Hence the option.
   *
   * @param {string} panelId — a registered panel id (e.g. 'inspiration-config')
   * @param {object} [opts]
   * @param {string} [opts.title] — header title (defaults to a prettified panelId)
   * @param {string} [opts.icon]  — header icon glyph
   * @param {boolean} [opts.closeParent=false] — also close the sheet when this closes
   * @returns {HTMLElement|null} the overlay element, or null on failure
   */
  openSubPanel(panelId, opts) {
    if (!opts) opts = {};
    const panel = this.getPanel(panelId);
    const c = this.container || (typeof document !== 'undefined' ? document.querySelector('#shell-inspector') : null);
    if (!c) return null;
    if (!panel && (!opts.props || !opts.props.html)) return null;
    // Idempotent: don't open the same sub-panel twice.
    const existing = c.querySelector('[data-subpanel="' + panelId + '"]');
    if (existing) return existing;

    // `standalone` — the sub-panel IS the inspector's only content (e.g. the
    // "Add API key" deep link). Open the inspector chrome without mounting a
    // base sheet behind it, and close the inspector when the sub-panel closes.
    const standalone = opts.standalone === true;
    let openedStandalone = false;
    if (standalone && !this.isOpen) {
      try {
        if (typeof this.open === 'function') { this.open(); openedStandalone = true; }
      } catch (_) { /* best-effort */ }
    }

    // Canonical display names for sub-panel heads whose panelId prettifies
    // to a legacy/internal name. User request: the Theme config sub-panel
    // must read "Theme", not "Color tint" (matches the Preferences tile).
    const SUBPANEL_TITLES = { 'color-tint': 'Theme' };
    const title = opts.title != null ? String(opts.title)
      : (SUBPANEL_TITLES[panelId] || panelId.replace(/-config$/, '').replace(/-/g, ' ').replace(/\b\w/g, function (ch) { return ch.toUpperCase(); }));
    const icon = opts.icon != null ? String(opts.icon) : '⚙️';
    // Optional header actions rendered in the head row between the title and
    // the ✕ close button (e.g. the gear detail's ⋯ overflow menu). Passed as
    // an HTML string via opts.headerActions so subpanel hosts keep their own
    // action markup + delegated wiring while still sitting in the canonical
    // head (user request: sp-detail-more belongs in the head, left of ✕).
    const headerActions = opts.headerActions != null ? String(opts.headerActions) : '';
    // Optional footer rendered OUTSIDE the scrollable body (below it), so
    // hosts can pin a persistent action bar (e.g. the gear detail's
    // Edit/Duplicate) to the bottom of the subpanel. The panel's transform
    // + backdrop-filter create a containing block that breaks position:
    // sticky inside the body, so the footer slot is the reliable way to
    // pin (user request: stick the actions to the bottom of the panel).
    const footerActions = opts.footerActions != null ? String(opts.footerActions) : '';

    const overlay = document.createElement('div');
    overlay.className = 'insp-subpanel-overlay';
    overlay.setAttribute('data-subpanel', panelId);
    overlay.setAttribute('role', 'presentation');
    overlay.innerHTML = ''
      + '<div class="insp-subpanel-backdrop" data-subpanel-close="true"></div>'
      + '<div class="insp-subpanel-panel" role="dialog" aria-modal="true" aria-label="' + _inspEscAttr(title) + '">'
      +   '<div class="insp-subpanel-head">'
      +     '<div class="h"><span class="insp-subpanel-icon">' + icon + '</span>'
      +       '<span class="insp-subpanel-title">' + _inspEscHtml(title) + '</span></div>'
      +     '<span class="insp-subpanel-head-actions">' + headerActions
      +       '<button type="button" class="insp-subpanel-close" data-subpanel-close="true" aria-label="' + _sheetT('shell.sheet.close', 'Close') + '">✕</button>'
      +     '</span>'
      +   '</div>'
      +   '<div class="insp-subpanel-body"></div>'
      +   (footerActions ? '<div class="insp-subpanel-footer">' + footerActions + '</div>' : '')
      + '</div>';
    c.appendChild(overlay);

    const bodyEl = overlay.querySelector('.insp-subpanel-body');
    if (opts.props && opts.props.html) {
      bodyEl.innerHTML = opts.props.html;
    }
    if (panel && typeof panel.mount === 'function') {
      try { panel.mount(bodyEl, opts.props ? opts.props : {}); } catch (_) { /* best-effort */ }
    }

    const close = () => {
      if (!overlay.parentNode) return;
      try { if (typeof panel.unmount === 'function') panel.unmount(); } catch (_) { /* best-effort */ }
      overlay.parentNode.removeChild(overlay);
      document.removeEventListener('keydown', onKey);
      // A sub-panel that arrived as the WHOLE sheet's purpose (a tapped event
      // handed over from a card) takes the sheet with it: after it, there is
      // nothing for the user to be looking at but the panel they came from.
      // A standalone sub-panel opened the inspector itself, so it closes it.
      if (openedStandalone) {
        try { if (typeof this.close === 'function') this.close(); } catch (_) { /* best-effort */ }
      } else if (opts.closeParent) {
        try { if (typeof this.close === 'function') this.close(); } catch (_) { /* best-effort */ }
      }
    };
    overlay.querySelectorAll('[data-subpanel-close]').forEach(function (btn) {
      btn.addEventListener('click', close);
    });
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      // Only the topmost sub-panel responds to ESC.
      const top = c.querySelector('.insp-subpanel-overlay:last-of-type');
      if (top === overlay) close();
    };
    document.addEventListener('keydown', onKey);
    return overlay;
  }

  /** Close the topmost open sub-panel (if any). @returns {boolean} */
  closeSubPanel() {
    const c = this.container;
    if (!c) return false;
    const top = c.querySelector('.insp-subpanel-overlay:last-of-type');
    if (!top) return false;
    const btn = top.querySelector('[data-subpanel-close]');
    if (btn) { btn.click(); return true; }
    if (top.parentNode) top.parentNode.removeChild(top);
    return true;
  }
}

/** Minimal HTML/attr escaper for sub-panel header strings. */
function _inspEscHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}
function _inspEscAttr(s) { return _inspEscHtml(s); }

/**
 * Default singleton for the 420px right-side inspector panel defined
 * in src/shell/chrome/Shell.html. Window-attached for legacy-script
 * callers + inline-handler compatibility.
 */
export const globalRightInspector = new InspectorSlot('shell-inspector');

if (typeof window !== 'undefined') {
  TripDialed.register('globalRightInspector', globalRightInspector);
  TripDialed.register('InspectorSlot', InspectorSlot);
  TripDialed.register('globalOpenGearClosetInline', function () {
    if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('gear');
    }
  });

  // P5.6 — Panel-as-modal path. Opens any registered panel as a
  // full-screen shared-modal overlay via globalShowSharedModal.
  // Usage: globalShowPanel('preferences') / globalShowPanel('map', { lat, lon })
  // Also handles alias remapping (mirrors mountPanel) and deployed-mode
  // inline panels (at-insp-* elements in ActiveTripView).
  TripDialed.register('globalShowPanel', function globalShowPanel(panelId, props) {
    if (!panelId) return false;
    // Alias support (mirrors mountPanel).
    if (panelId === 'history') panelId = 'trip-history';
    if (panelId === 'gear') panelId = 'gear-closet';

    // ── D17 (audit PR-SEP-11): the Active Trip branch ──────────────────
    // This function used to exist TWICE. `ActiveTripView.mjs` declared its own
    // `globalShowPanel` and assigned it to `window` at include time — and since
    // index-shell.html includes InspectorSlot at :1562 and ActiveTripView at
    // :1918, the AT copy was installed LAST and silently replaced the shell's.
    //
    // The two were not interchangeable, and the difference was a correctness
    // bug rather than a style one. The AT copy has NO WidgetRegistry FullWidget
    // bridge, and when an id matched nothing it substituted the FIRST inline
    // panel it could find:
    //
    //     if (!panelEls[panelName] && keys.length > 0) { panelName = keys[0]; }
    //
    // The rail dispatches every non-map tool tab through `globalShowPanel`
    // (`RailMounts.mjs:399`), and `pitch` / `journal` are ids only the BRIDGE
    // can open — so after entering an Active Trip, clicking Pitch either opened
    // the panel or landed on an unrelated one, depending on which copy had won.
    //
    // So the AT's routing is now an explicit BRANCH here rather than a second
    // implementation, and its silent substitution is gone (below). The AT copy
    // in ActiveTripView.mjs no longer assigns this global.
    if (panelId === 'preferences') {
      if (window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('preferences', props); return true; } catch (_) {}
      }
    }
    // Hydration & Nutrition gets the FULL planner sheet (user requests: the
    // Active Trip rail tab and the widgets' "meal planner" doorways must open
    // the planner itself, not a slice of it). The planner is a workspace —
    // library, picks, shopping list — and the AT side column squeezed it to a
    // few rows. It rides the canonical rail sheet (mountPanel), the surface
    // that keeps its event wiring; the shared-modal getContent() path would
    // paint the same markup with no handlers.
    if (panelId === 'hydration-and-nutrition') {
      if (window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        try {
          if (window.globalRightInspector.mountPanel(panelId, props, { fullscreen: true })) return true;
        } catch (_) { /* fall through to the modal / AT routing */ }
      }
    }
    // AT side-panel names that are not rail tabs map to their canonical tab
    // (the 🚀 Active tab), so the rail highlight and `td_rail_active` stay in
    // sync with the panel that actually opened.
    var AT_RAIL_TAB_FOR_PANEL = { activetrip: 'active', 'active-trip': 'active', depart: 'active' };
    var atRouter = (typeof window !== 'undefined') ? window.atRoutePanelToSideInspector : null;
    if (typeof atRouter === 'function') {
      try {
        if (atRouter(panelId, props)) {
          var atRailTabId = AT_RAIL_TAB_FOR_PANEL[panelId] || panelId;
          var atRail = document.getElementById('shell-rail');
          if (atRail) {
            var atTabs = atRail.querySelectorAll('.rail-tab[data-tab]');
            for (var t = 0; t < atTabs.length; t++) {
              var on = atTabs[t].getAttribute('data-tab') === atRailTabId;
              atTabs[t].setAttribute('aria-selected', on ? 'true' : 'false');
              atTabs[t].setAttribute('tabindex', on ? '0' : '-1');
            }
          }
          try {
            if (window.localStorage) window.localStorage.setItem('td_rail_active', atRailTabId);
          } catch (_) {}
          return true;
        }
      } catch (_) { /* fall through to the shell's own routing */ }
    }

    var insp = window.globalRightInspector;
    if (!insp) return false;
    var panel = insp.getPanel(panelId);

    // ── WidgetRegistry bridge: FullWidget variants ──────────────
    // When the panel isn't registered with InspectorSlot, check if
    // WidgetRegistry has a {Name}Full variant. This bridges the 30
    // *FullWidget.mjs files (registered with WidgetRegistry) into the
    // inspector rail. Permanently registers with _isBridge:true so
    // unmountCurrent always finds it for cleanup, and the _isBridge
    // flag below gates the modal path from picking it up.
    if (!panel) {
      var fullName = panelId.charAt(0).toUpperCase() + panelId.slice(1) + 'Full';
      var wr = (typeof window !== 'undefined' && window.WidgetRegistry) ? window.WidgetRegistry : null;
      var fw = null;
      if (wr && typeof wr.has === 'function' && wr.has(fullName)) {
        fw = wr.get(fullName);
      }
      if (fw && typeof fw.mount === 'function') {
        if (!insp.getPanel(panelId)) {
          insp.registerPanel(panelId, {
            _isBridge: true,
            mount: function (target, p) { fw.mount(target, p || {}); },
            unmount: fw.unmount ? function () { try { fw.unmount(); } catch (_) {} } : undefined
          });
        }
        panel = insp.getPanel(panelId);
      }
    }

    // If panel is a bridge-registered FullWidget, mount in rail (not modal).
    if (panel && panel._isBridge) {
      insp.mountPanel(panelId, props);
      return;
    }

    if (!panel) {
      // Deployed-mode inline panels: when the panel isn't registered,
      // check if there's a corresponding inline panel in the DOM
      // (ActiveTripView's inline inspector panels). If found, show
      // it and hide the others.
      var panelIdToShow = panelId;
      var inspContainer = document.querySelector('.at-inspector') || document.getElementById('shell-inspector');
      if (inspContainer) {
        var allInlinePanels = inspContainer.querySelectorAll('.at-insp-panel, [data-panel-name]');
        for (var i = 0; i < allInlinePanels.length; i++) allInlinePanels[i].hidden = true;
        var matches = inspContainer.querySelectorAll('[data-panel-name="' + panelIdToShow + '"]');
        if (matches.length > 0) {
          var target = null;
          for (var m = 0; m < matches.length; m++) {
            var isOuter = false;
            for (var n = 0; n < matches.length; n++) {
              if (m !== n && matches[n].contains(matches[m])) {
                isOuter = true;
                break;
              }
            }
            if (!isOuter) {
              target = matches[m];
              break;
            }
          }
          if (!target) target = matches[0];
          target.hidden = false;
          return;
        }
      }
      console.warn('[globalShowPanel] panel not registered: ' + panelId);
      return;
    }
    // Get the panel content HTML via getContent() (panels that render
    // pure HTML should implement this). We do NOT fall back to calling
    // mount(tmp) because some panels (MapPanel, CrewPanel) have side
    // effects in mount() that would fire as a byproduct.
    var bodyHtml = '';
    if (typeof panel.getContent === 'function') {
      try { bodyHtml = panel.getContent(props) || ''; } catch (_) { bodyHtml = ''; }
    }
    if (!bodyHtml) bodyHtml = '<div style="padding:24px;color:#888;text-align:center;">This panel opens in its own view. Use the rail tab to access it.</div>';
    // Map panel ids to icons for the modal header.
    var ICONS = {
      preferences: '⚙️', map: '🌍', favourites: '⭐', crew: '👥',
      celestial: '🌌', lunar: '🌙', 'trip-history': '📜',
      widgets: '🧩', 'gear-optimizer': '⚖️',
      'gear-closet': '📦', discovery: '🧭', skytime: '🌇',
      'hydration-and-nutrition': '🍽️',
      profile: '👤', 'set-location': '📍',
      'pitch-guide': ((typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgCamp) || '⛺'),
      'PitchFull': ((typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgCamp) || '⛺'),
      // 🆘 — the Travel Helper plugin's own mark, the same one its rail tab and
      // its Extensions card wear (see the sheet-head map above).
      'travelHelper': '🆘',
      'font-size': '🔤', language: '🌐', 'color-tint': '🎨',
    };
    var ICON = ICONS[panelId] || ((typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgClipboard) || '📋');
    // This modal header derives its title from the panel id. A panel that needs
    // a different name carries it in the rail-sheet dictionary instead
    // (`shell.sheet.title.<id>`, read by _sheetT) — that is where
    // 'travelHelper' → "Travel Helper" lives, because TravelHelperPanel sets `_isBridge` and
    // therefore opens in the sheet rather than through this modal. The former
    // per-id override map here held only that one entry, and the `_isBridge`
    // branch above returns before this line, so it was unreachable.
    var TITLE = panelId.charAt(0).toUpperCase() + panelId.slice(1).replace(/-/g, ' ');
    if (typeof window.globalShowSharedModal !== 'function') {
      console.warn('[globalShowPanel] globalShowSharedModal unavailable — cannot open modal for: ' + panelId);
      return;
    }
    try {
      window.globalShowSharedModal({
        id: 'smc-panel-' + panelId,
        icon: ICON,
        title: TITLE,
        bodyHtml: bodyHtml,
      });
    } catch (_) { /* best-effort */ }
  });

  // P5.12 — Drain the pending-registration queue. Sidecar panels
  // (src/panels/WidgetPanel.mjs, CelestialOutlookPanel.mjs, any future
  // src/panels/*.mjs) append {id, loader} into window.__pendingRegistrations
  // whenever they evaluate BEFORE InspectorSlot is on window — typical
  // when both files load as separate <script type="module"> whose
  // evaluation order isn't guaranteed (no DOMContentLoaded retry trigger
  // is then available). This block drains the queue as soon as
  // InspectorSlot is live. Sidecar `_wgTryRegister`/`_celTryRegister`
  // push their entries to the same queue; registerIfReady is internally
  // idempotent against repeats so draining once is enough.
  window.__pendingRegistrations = window.__pendingRegistrations || [];
  if (window.__pendingRegistrations.length > 0) {
    var __inspPending = window.__pendingRegistrations.slice();
    window.__pendingRegistrations = [];
    for (var __inspI = 0; __inspI < __inspPending.length; __inspI++) {
      var __inspItem = __inspPending[__inspI];
      if (!__inspItem || !__inspItem.id) continue;
      try {
        window.globalRightInspector.registerIfReady(__inspItem.id, __inspItem.loader);
      } catch (_) { /* best-effort — registerIfReady is idempotent */ }
    }
  }

  // P5.17 — Live devtools state dumper. When a sidebar panel click "doesn't
  // show anything", call `window.__tdDiagDumpPanel()` from devtools to get
  // a single-object dump covering: container classes + computed width /
  // transform / visibility / z-index; wrapper presence + visibility /
  // transform; body child count + first element tag + 200-char snippet;
  // registered panel IDs + active panel id; pending-queue length. From
  // those 6 fields we can pinpoint:
  //   - "registration never ran" → registeredPanelIds missing the tab.id
  //   - "registration ran but mount() wrote nothing" → bodyChildCount = 0
  //   - "registration ran + content rendered, but slot CSS hides it" →
  //     containerVisible or wrapperVisible = 'hidden', OR containerWidth
  //     = '0px', OR containerTransform contains translateX(...)
  //   - "Z-below sibling element" → containerZindex lower than a sibling's
  window.__tdDiagDumpPanel = function () {
    if (typeof document === 'undefined') return null;
    var c = document.getElementById('shell-inspector');
    if (!c) {
      globalThis._Logger?.info('[TD-DIAG] #shell-inspector missing from DOM');
      return null;
    }
    var insp = window.globalRightInspector;
    var registeredPanelIds = (insp && insp._panels) ? Array.from(insp._panels.keys()) : [];
    var cs = (typeof window.getComputedStyle === 'function') ? window.getComputedStyle(c) : null;
    var wrapper = c.querySelector('.rail-sheet-wrapper');
    var ws = wrapper ? window.getComputedStyle(wrapper) : null;
    var bodyEl = c.querySelector('.rail-sheet-body');
    var dump = {
      containerClasses: c.className,
      containerWidth: cs && cs.width,
      containerRight: cs && cs.right,
      containerTransform: cs && cs.transform,
      containerVisibility: cs && cs.visibility,
      containerZindex: cs && cs.zIndex,
      wrapperExists: !!wrapper,
      wrapperClasses: wrapper && wrapper.className,
      wrapperWidth: ws && ws.width,
      wrapperVisibility: ws && ws.visibility,
      wrapperTransform: ws && ws.transform,
      bodyExists: !!bodyEl,
      bodyChildCount: bodyEl && bodyEl.children.length,
      bodyFirstChildTag: bodyEl && bodyEl.firstElementChild && bodyEl.firstElementChild.tagName,
      bodyInnerSnippet: (bodyEl && bodyEl.innerHTML) ? bodyEl.innerHTML.slice(0, 200) : '(empty)',
      registeredPanelIds: registeredPanelIds,
      activePanelId: insp && insp._activePanelId,
      pendingQueueLength: (window.__pendingRegistrations || []).length,
      windowWidgetPanel: typeof window.WidgetPanel,
      windowCelestialOutlookPanel: typeof window.CelestialOutlookPanel
    };
    globalThis._Logger?.info('[TD-DIAG] inspector state', dump);
    return dump;
  };

  // P5.17 — ?tddiag=1 query-param enables runtime trace. Sidebar + mount
  // code paths check `window.__tdDiagPanel === true` and log gate their
  // diagnostics behind it so regular users see no console noise.
  if (typeof window.location !== 'undefined' &&
      /[?&]tddiag=1\b/.test(window.location.search || '')) {
    window.__tdDiagPanel = true;
    globalThis._Logger?.info('[TD-DIAG] Diagnostics ON. Click sidebar buttons + watch console. '
      + 'At any time call window.__tdDiagDumpPanel() for current state.');
  }

  // PR-R3.3 — Wire ShellMode → active panel onModeChange forwarding.
  // When the shell mode changes (dashboard ↔ designing ↔ deployed),
  // notify the active panel so it can adapt its UI (e.g. hide/show
  // mode-specific controls). Panels opt in by implementing onModeChange().
  if (typeof window !== 'undefined' && window.globalShellMode &&
      typeof window.globalShellMode.onChange === 'function') {
    window.globalShellMode.onChange(function (newMode) {
      try { globalRightInspector._notifyModeChange(newMode); } catch (_) { /* best-effort */ }
    });
  }
}