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
  setContent(htmlStringOrElement) {
    const c = this.container;
    if (!c) return false;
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
    return true;
  }

  /** Open the inspector (adds .inspector-open class). No-op if missing. */
  open() {
    this.isOpen = true;
    const c = this.container;
    if (c) c.classList.add('inspector-open');
  }

  /** Close the inspector (removes .inspector-open class). No-op if missing. */
  close() {
    this.isOpen = false;
    const c = this.container;
    if (c) c.classList.remove('inspector-open');
  }

  /** Toggle open/close based on current isOpen state. */
  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  // ── P5.1 Panel registry ─────────────────────────────────────────────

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

  /**
   * Mount a registered panel into the inspector slot.
   * Unmounts the current panel first (if any).
   * @param {string} panelId
   * @param {object} [props] — forwarded to mount(slotEl, props)
   * @returns {boolean} — false if panelId not registered or container missing
   */
  mountPanel(panelId, props) {
    const panel = this._panels.get(panelId);
    if (!panel) return false;
    const c = this.container;
    if (!c) return false;
    // Unmount current panel first (clears container + calls unmount lifecycle).
    this.unmountCurrent();
    panel.mount(c, props);
    this._activePanelId = panelId;
    this.open();
    return true;
  }

  /**
   * Unmount the currently active panel (if any).
   * Calls the panel's unmount() lifecycle hook, then clears the container.
   */
  unmountCurrent() {
    // A.3 PR-N — always clear the container, not just when _activePanelId
    // is set. The DashboardView (and other views) inject static content
    // into the inspector via setContent() WITHOUT setting _activePanelId
    // — when the user then clicks a rail tab to mount a panel, the
    // previous container contents (the dashboard's 4 inspector cards:
    // Lifetime Stats / Achievements / Tips / Sponsor) would remain at
    // the top while the new panel mounts BELOW them. Since the inspector
    // is `overflow: hidden` with width transitioning 0→420px on open(),
    // the new panel sits way below the visible viewport and appears to
    // never mount. Removing the early return + always wiping innerHTML
    // guarantees a blank slate for the next mount.
    if (this._activePanelId) {
      const panel = this._panels.get(this._activePanelId);
      if (panel && typeof panel.unmount === 'function') {
        try { panel.unmount(); } catch (_) { /* best-effort */ }
      }
      this._activePanelId = null;
    }
    const c = this.container;
    if (c) c.innerHTML = '';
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
}

/**
 * Default singleton for the 420px right-side inspector panel defined
 * in src/shell/chrome/Shell.html. Window-attached for legacy-script
 * callers + inline-handler compatibility.
 */
export const globalRightInspector = new InspectorSlot('shell-inspector');

if (typeof window !== 'undefined') {
  window.globalRightInspector = globalRightInspector;
  window.InspectorSlot = InspectorSlot;

  // P5.6 — Panel-as-modal path. Opens any registered panel as a
  // full-screen shared-modal overlay via globalShowSharedModal.
  // Usage: globalShowPanel('preferences') / globalShowPanel('map', { lat, lon })
  window.globalShowPanel = function globalShowPanel(panelId, props) {
    if (!panelId) return;
    var insp = window.globalRightInspector;
    if (!insp) return;
    var panel = insp.getPanel(panelId);
    if (!panel) {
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
      preferences: '⚙️', map: '🗺️', favourites: '⭐', crew: '👥',
      celestial: '🌌', lunar: '🌙', 'trip-history': '📜',
      widgets: '🧩', 'gear-optimizer': '⚖️',
    };
    var ICON = ICONS[panelId] || '📋';
    if (typeof window.globalShowSharedModal !== 'function') {
      console.warn('[globalShowPanel] globalShowSharedModal unavailable — cannot open modal for: ' + panelId);
      return;
    }
    try {
      window.globalShowSharedModal({
        id: 'smc-panel-' + panelId,
        icon: ICON,
        title: panelId.charAt(0).toUpperCase() + panelId.slice(1).replace(/-/g, ' '),
        bodyHtml: bodyHtml,
      });
    } catch (_) { /* best-effort */ }
  };
}