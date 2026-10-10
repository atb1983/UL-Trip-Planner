/**
 * js/glance-mode.mjs
 * ─────────────────────────────────────────────────────────────────────
 * PR-15 — the glance-mode density dial: ONE persisted switch that shrinks
 * every widget card on the Dashboard and the Active Trip to its one-line
 * (mini) summary, and puts every card back exactly as the user had it when
 * the dial is switched off.
 *
 * Loaded as a real ESM script from src/views/index-shell.html, beside
 * app-cache / trip-dialed-storage / plugin-event-bus: an IIFE that attaches
 * ONE documented window bridge (`window.GlanceMode`) with no load-time DOM
 * work beyond the deferred re-apply below, so it is safe as a module script.
 *
 * ── PERSISTED KEY (this module is the single writer) ──────────────
 *   key        td_glance_mode
 *              Flat, beside td_widget_state / td_widget_visibility /
 *              td_widget_order — the widget-LAYOUT preference family, which
 *              TripDialedStorage.resetOwned() deliberately preserves (the
 *              namespaced tripdialed.storage.v1.* keys are the reset-owned
 *              ones). Keeping the density dial in that family means "reset
 *              app data" does not silently change how the user's cards look.
 *   shape      {"enabled": boolean}
 *              An object, not a bare flag, so a future density option can
 *              join it without a second key.
 *   default    absent, malformed, or any non-object value ⇒ OFF (fail closed).
 *              The strings "1"/"true" (and the object form) count as ON, so a
 *              hand-written value can never be half-read.
 *   migration  none — the key is new. No legacy key is read, and none is
 *              retired.
 *   removal    delete td_glance_mode (or TripDialedStorage.remove). Nothing
 *              else in the tree reads it.
 *   owner      this module only. Per-card state is NOT persisted here: that
 *              stays td_widget_state, owned by WidgetActionMenu /
 *              DashboardView's section tools.
 *
 * ── WHY THE USER'S OWN LAYOUT SURVIVES ───────────────────────────
 * Enabling records each slot's own state BEFORE collapsing it, and disabling
 * writes those recorded states back. So a card the user had expanded returns
 * expanded, a card they had collapsed stays collapsed, and the dial is not a
 * destructive "expand everything" button. The module drives the canonical
 * WidgetRegistry.setWidgetState seam (the same one the ⋯ menu and the section
 * ⊞/⊟ buttons use), so the mini/expanded DOM contract stays single-sourced.
 *
 * Tests: js/glance-mode.tests.js · e2e/glance-mode-density.spec.mjs
 */
(function () {
  'use strict';

  /** The persisted preference key (see the header contract). */
  var KEY = 'td_glance_mode';

  /**
   * The card grids this dial governs. Both surfaces, both sections — the
   * Dashboard's #dw-* pair and the Active Trip's #ov-* pair (the AT reuses the
   * same visibility/order contracts, so density belongs to both).
   */
  var GRID_IDS = ['dw-focus-grid', 'dw-secondary-grid', 'ov-focus-grid', 'ov-secondary-grid'];

  /** dom attribute mirror, for CSS hooks + browser assertions. */
  var DOM_ATTR = 'data-glance';

  /** slotId → the state the card had when the dial collapsed it. */
  var _remembered = {};
  /** { enabled: boolean } — the live value, mirrored to localStorage on set(). */
  var _enabled = false;
  /** Subscribers notified after every successful set(). */
  var _listeners = [];

  // ── persistence ───────────────────────────────────────────────────

  /**
   * Read the persisted preference. Any shape that is not a boolean-bearing
   * object (or the "1"/"true" string a hand-edited value might hold) is OFF:
   * a density dial that guesses is worse than one that defaults to the layout
   * the user already understands.
   * @returns {boolean}
   */
  function read() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw === null || raw === undefined || raw === '') return false;
      if (raw === '1' || raw === 'true') return true;
      if (raw === '0' || raw === 'false') return false;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed.enabled === true;
    } catch (_) { /* private mode / malformed JSON ⇒ OFF */ }
    return false;
  }

  /** @param {boolean} on */
  function write(on) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ enabled: !!on }));
    } catch (_) { /* private mode / quota — the in-memory value still applies */ }
  }

  // ── the card set ──────────────────────────────────────────────────

  /**
   * Every widget slot in the governed grids, in document order.
   * @returns {HTMLElement[]}
   */
  function slots() {
    var out = [];
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return out;
    for (var g = 0; g < GRID_IDS.length; g++) {
      var grid = document.getElementById(GRID_IDS[g]);
      if (!grid || typeof grid.querySelectorAll !== 'function') continue;
      var found = grid.querySelectorAll('[data-widget]');
      for (var i = 0; i < found.length; i++) out.push(found[i]);
    }
    return out;
  }

  /** The current state of a slot ('expanded' by default), via the registry. */
  function stateOf(slot) {
    try {
      if (window.WidgetRegistry && typeof window.WidgetRegistry.getWidgetState === 'function') {
        return window.WidgetRegistry.getWidgetState(slot);
      }
    } catch (_) {}
    return (slot && typeof slot.getAttribute === 'function' && slot.getAttribute('data-widget-state')) || 'expanded';
  }

  /**
   * Set a slot's display state through the canonical registry seam, falling
   * back to the raw attribute when the registry is unavailable (early boot,
   * test sandboxes). Mirrors WidgetRegistry.setWidgetState's wrapper mirror so
   * the widget-scoped CSS matches either way.
   */
  function setState(slot, state) {
    if (!slot) return;
    try {
      if (window.WidgetRegistry && typeof window.WidgetRegistry.setWidgetState === 'function') {
        window.WidgetRegistry.setWidgetState(slot, state);
        return;
      }
    } catch (_) { /* fall through to the attribute contract */ }
    try {
      if (typeof slot.setAttribute !== 'function') return;
      slot.setAttribute('data-widget-state', state);
      var wrapper = typeof slot.querySelector === 'function'
        ? slot.querySelector(':scope > .widget, :scope > [class*="widget"]') : null;
      if (wrapper && typeof wrapper.setAttribute === 'function') {
        if (state === 'expanded') wrapper.removeAttribute('data-widget-state');
        else wrapper.setAttribute('data-widget-state', state);
      }
    } catch (_) {}
  }

  /** Mirror the live value onto the document element (CSS hook + assertions). */
  function syncDom() {
    try {
      if (typeof document !== 'undefined' && document.documentElement &&
          typeof document.documentElement.setAttribute === 'function') {
        document.documentElement.setAttribute(DOM_ATTR, _enabled ? 'on' : 'off');
      }
    } catch (_) {}
  }

  // ── apply / restore ───────────────────────────────────────────────

  /**
   * Collapse every governed card to its one-line summary. Idempotent, and safe
   * to call on every arrange pass: a slot already collapsed keeps the state it
   * was REMEMBERED with (a user's manual expand after the dial went on is not
   * adopted as the "original" state, so switching the dial off cannot be
   * hijacked into an expand-all).
   * @returns {number} how many cards were put into mini.
   */
  function apply() {
    if (!_enabled) { syncDom(); return 0; }
    var list = slots();
    var applied = 0;
    for (var i = 0; i < list.length; i++) {
      var slot = list[i];
      if (!slot || !slot.id) continue;
      if (!Object.prototype.hasOwnProperty.call(_remembered, slot.id)) {
        _remembered[slot.id] = stateOf(slot);
      }
      setState(slot, 'mini');
      applied++;
    }
    syncDom();
    return applied;
  }

  /**
   * Put every card the dial collapsed back the way it was.
   * @returns {number} how many cards were restored.
   */
  function restore() {
    var ids = Object.keys(_remembered);
    var restored = 0;
    var byId = {};
    var list = slots();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id) byId[list[i].id] = list[i];
    }
    for (var j = 0; j < ids.length; j++) {
      var slot = byId[ids[j]];
      if (!slot) continue; // grid rebuilt without this card — nothing to put back
      setState(slot, _remembered[ids[j]] === 'mini' ? 'mini' : 'expanded');
      restored++;
    }
    _remembered = {};
    syncDom();
    return restored;
  }

  /** Notify subscribers with the new value. */
  function emit() {
    for (var i = 0; i < _listeners.length; i++) {
      try { _listeners[i](_enabled); } catch (_) { /* a bad listener is not our failure */ }
    }
  }

  /**
   * Switch the dial. Persists, applies or restores, then notifies.
   * @param {boolean} on
   * @returns {boolean} the value now in force.
   */
  function set(on) {
    var next = !!on;
    if (next === _enabled) return _enabled;
    _enabled = next;
    write(_enabled);
    if (_enabled) apply();
    else restore();
    syncDom();
    emit();
    return _enabled;
  }

  /** Flip the dial. @returns {boolean} the value now in force. */
  function toggle() { return set(!_enabled); }

  /**
   * Subscribe to changes; the listener is called with the new boolean.
   * @param {(on: boolean) => void} fn
   * @returns {() => void} unsubscribe
   */
  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    _listeners.push(fn);
    return function () {
      var i = _listeners.indexOf(fn);
      if (i !== -1) _listeners.splice(i, 1);
    };
  }

  /** Diagnostics for tests + the audit: the value, and what it collapsed. */
  function snapshot() {
    return { enabled: _enabled, remembered: JSON.parse(JSON.stringify(_remembered)) };
  }

  /** Forget the recorded states (used by tests; not a user-facing action). */
  function _forget() { _remembered = {}; }

  // ── boot ──────────────────────────────────────────────────────────
  // Module scripts are deferred, so the shell's classic boot may already have
  // arranged the grids: read the preference and apply once the current task
  // ends. The arrange hooks in DashboardView/ActiveTripView keep it applied
  // when a grid is rebuilt (mounts, visibility toggles, step changes).
  _enabled = read();
  syncDom();
  if (_enabled) {
    try { setTimeout(apply, 0); } catch (_) { apply(); }
    try {
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('DOMContentLoaded', apply);
        window.addEventListener('load', apply);
      }
    } catch (_) {}
  }

  window.GlanceMode = {
    KEY: KEY,
    DOM_ATTR: DOM_ATTR,
    GRID_IDS: GRID_IDS.slice(),
    isEnabled: function () { return _enabled; },
    read: read,
    set: set,
    toggle: toggle,
    apply: apply,
    restore: restore,
    subscribe: subscribe,
    snapshot: snapshot,
    _forget: _forget,
  };
})();
