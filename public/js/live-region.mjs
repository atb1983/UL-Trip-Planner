/**
 * public/js/live-region.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-F a11y foundation. Single aria-live="polite" region shared
 * across the app so toast / insight / score / status updates announce
 * to screen readers without every caller managing its own live region
 * (which leads to duplicate announcements and screen-reader noise).
 *
 *   LiveRegion.announce('Safety score updated to 92 (GREEN).');
 *
 * Lazily injects one `<div role="status" aria-live="polite"
 * aria-atomic="true">` into <body> on first call. Reuses the same
 * node so screen readers don't get spammed by repeated announcements
 * (browsers debounce identical content; we sidestep that by clearing
 * before re-setting).
 *
 * Visual: hidden via the standard clip-rect visually-hidden pattern —
 * NOT `display: none` (which would remove the element from the
 * accessibility tree + make it unfocusable). See `.sr-only` CSS
 * convention.
 *
 * Exposed as both a singleton ESM export and `window.LiveRegion`.
 */
// ESM strict mode disallows declaring two bindings with the same name
// in module scope. The class lives as _LiveRegionClass (an internal
// name) and the exported singleton — exposed as `LiveRegion` to all
// callers — is the class instance. A previous revision collided at
// parse time ("Identifier 'LiveRegion' has already been declared").
class _LiveRegionClass {
  constructor() {
    this._node = null;
  }
  _ensureNode() {
    if (this._node && this._node.isConnected) return this._node;
    if (typeof document === 'undefined') return null;
    const node = document.createElement('div');
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
    node.className = 'sr-only';
    // Visually-hidden via clip rect (NOT display:none).
    node.style.cssText =
      'position:absolute;width:1px;height:1px;padding:0;margin:-1px;' +
      'overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;';
    document.body.appendChild(node);
    this._node = node;
    return node;
  }
  announce(msg) {
    const node = this._ensureNode();
    if (!node) return;
    // Clear then set: identical-content debouncing in some screen
    // readers would otherwise swallow repeat announcements (e.g. score
    // updates that happen to land on the same value twice in a row).
    node.textContent = '';
    // 50 ms delay so the empty-state transition is observed by the
    // accessibility tree; re-setting immediately would race with the
    // previous frame.
    setTimeout(() => { node.textContent = String(msg == null ? '' : msg); }, 50);
  }
  reset() {
    if (this._node) this._node.textContent = '';
  }
}

export const LiveRegion = new _LiveRegionClass();

if (typeof window !== 'undefined') {
  window.LiveRegion = LiveRegion;
}
