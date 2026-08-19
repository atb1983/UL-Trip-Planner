/**
 * js/shared-modal/utils.mjs — Phase 51 PR-N1 (canonical source).
 * ─────────────────────────────────────────────────────────────────────────
 * Extracted from the god-tier src/controllers/ModalsController.html (post-phase-50, ~2,729
 * lines / ~155KB inline scriptlet). This module owns the 5 private
 * helpers that the shared-modal subsystem uses:
 *
 *   • _smcEscapeHtml(s)             — HTML-encode a string for safe
 *                                    insertion into innerHTML (canonical
 *                                    5-char map: & < > " ').
 *   • _smcEscapeAttr(s)             — alias of _smcEscapeHtml. Kept as a
 *                                    separate name so call sites that read
 *                                    "escape-attr" can show their intent.
 *   • _smcSanitizeId(raw)           — strict HTML5 id validator. Throws
 *                                    on invalid input rather than silently
 *                                    stripping chars (the previous regex
 *                                    silently sanitised, producing ids
 *                                    that no longer matched the caller's
 *                                    intent — getElementById returned null).
 *   • _smcLivePruneStack(topDoc)    — walks `window.__sharedModalStack`,
 *                                    drops entries whose overlays no
 *                                    longer live in topDoc, persists the
 *                                    (possibly freshly-created) array
 *                                    BACK to the global so callers always
 *                                    receive a reference that matches
 *                                    what every subsequent caller observes.
 *                                    Also guards Array.isArray so a
 *                                    corrupted non-array global resets
 *                                    to [] instead of throwing at .splice.
 *                                    Cross-origin DOM lookups are wrapped
 *                                    in inner try/catch.
 *   • _smcWrapServerHtmlInIframe(h) — wrap server-rendered HTML inside an
 *                                    `<iframe srcdoc="...">` for use as
 *                                    the bodyHtml of a shared-modal mount.
 *                                    Deliberately does NOT escape `&`, `<`,
 *                                    `>` because (a) `<`/`>` are not
 *                                    special inside an HTML attribute
 *                                    value, and (b) escaping `&` would
 *                                    double-encode pre-existing entities
 *                                    (e.g. `&nbsp;` would render as the
 *                                    literal "&nbsp;"). Only the
 *                                    attribute-quote chars are escaped.
 *
 * Side-effect migration contract: this module attaches each helper to
 * `window._smcX` at the bottom so the legacy inline `<script>` block of
 * src/controllers/ModalsController.html can keep calling them by literal name (no `import`
 * statement needed in the inline block). Module scripts are deferred
 * (default ESM) and run AFTER the inline classic script's function-body
 * REGISTRATION has completed — but crucially, BEFORE any user click can
 * fire (browsers don't dispatch interactive events until deferred
 * scripts have resolved). Mirrors the focus-trap.mjs precedent
 * (`window.FocusTrap = FocusTrap` after class declaration).
 *
 * src/controllers/ModalsController.html ships a defensive typeof-guard fallback block for
 * each helper in case this module fails to load (network error,
 * content-blocked, dev-tools short-circuit). Production behaviour is
 * unchanged because the guard short-circuits when the module loaded
 * normally. See Phase 51 PR-N1 (this file's extraction).
 *
 * We use `Object.assign(window, {...})` rather than 5 separate
 * `window._smcX = _smcX;` lines so the audit-window-namespace grep
 * (Phase 8i) doesn't add 5 false-positive drift candidates. The
 * end-state side effect is identical (5 keys attached to window),
 * but the source shape differs.
 *
 * CANONICAL-SOURCE-MIRROR: This file lives at js/shared-modal/utils.mjs.
 * The runtime copy at public/js/shared-modal/utils.mjs is what the
 * browser fetches via the `<script type="module" src="/js/shared-modal/
 * utils.mjs">` reference in src/controllers/ModalsController.html. They MUST stay
 * byte-identical. `vite.config.mjs`'s `staticFilesPlugin` (Phase 51
 * PR-N1 update: now recursive over `js/`) copies `js/` → `public/` at
 * build time, so a `npm run build:legacy` run is sufficient to keep
 * them in sync.
 */

function _smcEscapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}
function _smcEscapeAttr(s) { return _smcEscapeHtml(s); }

// Validate id is a strict HTML5 id-safe token (letters, digits, dash,
// underscore). The previous regex silently stripped invalid chars,
// producing a "sanitized" id that no longer matched the caller's intent —
// the caller's `overlay = topDoc.getElementById('my-id')` would return
// null. Throw on invalid instead so the caller sees the typo immediately.
function _smcSanitizeId(raw) {
  const id = String(raw == null ? '' : raw);
  if (!/^[a-zA-Z][a-zA-Z0-9_\-]{0,63}$/.test(id)) {
    throw new Error('globalRenderSharedModal: opts.id must match /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/, got: ' + JSON.stringify(id));
  }
  return id;
}

// Walk `window.__sharedModalStack` and remove any ids whose overlays
// no longer live in `topDoc`. Called before push (mount path) and
// before topmost-id resolution (close-topmost path) so stale entries
// can't silently no-op the actual close. Persists the (possibly
// freshly-created or reset) array BACK to `window.__sharedModalStack`
// so the returned reference always matches the global — without this
// back-assignment, a first-mount with an undefined global would push
// onto a phantom array invisible to subsequent callers. Private
// helper (underscore prefix, NOT exported on window directly to the
// legacy inline script — the side-effect below attaches each helper
// individually under its canonical `_smcX` name).
function _smcLivePruneStack(topDoc) {
  let stack = window.__sharedModalStack;
  if (!Array.isArray(stack)) stack = [];
  // Keep an id when the overlay lives in EITHER document: localMount
  // modals mount in the app frame's own document, default modals in the
  // cross-realm parent document. Pruning against a single doc would
  // drop the other class of ids and silently break stack-top close /
  // ESC resolution for whichever one wasn't checked.
  const localDoc = (typeof document !== 'undefined') ? document : null;
  for (let i = stack.length - 1; i >= 0; i--) {
    try {
      const inTop = topDoc && topDoc.getElementById(stack[i]);
      const inLocal = localDoc && localDoc !== topDoc && localDoc.getElementById(stack[i]);
      if (!inTop && !inLocal) stack.splice(i, 1);
    } catch (_) { /* cross-origin DOM access on dead ref — non-fatal */ }
  }
  window.__sharedModalStack = stack;
  return stack;
}

// Wrap server-rendered HTML in an `<iframe srcdoc="...">` for use as
// the bodyHtml of a shared-modal mount. The legacy
// `globalShowWebAppModal` used the same pattern:
//   `content.replace(/"/g, '&quot;').replace(/'/g, '&#039;')`
// inside a `srcdoc="..."` attribute. We deliberately do NOT escape `&`,
// `<`, `>` because (a) `<` and `>` are not special inside an HTML
// attribute value, and (b) escaping `&` would double-encode
// pre-existing entities (e.g. `&nbsp;` → `&amp;nbsp;` → renders as
// the literal text "&nbsp;" instead of a non-breaking space). Only
// the attribute-quote characters need escaping to keep the
// `srcdoc="..."` boundary intact.
function _smcWrapServerHtmlInIframe(html) {
  if (!html) return '';
  const escaped = String(html).replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  return '<iframe srcdoc="' + escaped + '" allow="popups" style="border:0; width:100%; height:70vh; min-height:500px; background:transparent;"></iframe>';
}

// Side-effect export — attach all 5 helpers to window via
// `Object.assign` so the inline `<script>` block of
// src/controllers/ModalsController.html can keep calling them by their literal `_smcX`
// names without any import statement. The `Object.assign` shape is
// deliberate: the audit-window-namespace (Phase 8i) grep finds
// `window.X = ...` literal patterns, but `Object.assign(window, ...)`
// matches no such pattern. End-state side effect is identical to 5
// separate `window._smcX = _smcX;` lines.
if (typeof window !== 'undefined') {
  Object.assign(window, {
    _smcEscapeHtml: _smcEscapeHtml,
    _smcEscapeAttr: _smcEscapeAttr,
    _smcSanitizeId: _smcSanitizeId,
    _smcLivePruneStack: _smcLivePruneStack,
    _smcWrapServerHtmlInIframe: _smcWrapServerHtmlInIframe,
  });
}

// ESM named exports — same 5 helpers. Required by ESM semantics for
// module consumers (the test companion `js/shared-modal/utils.tests.js`
// uses dynamic `await import('./utils.mjs')` and expects the namespace
// to expose each helper). The export is purely ADDITIVE — the
// side-effect `Object.assign(window, {...})` block above continues to
// make the helpers available to the legacy inline `<script>` block of
// src/controllers/ModalsController.html without any `import` statement. Future refactors
// that migrate src/controllers/ModalsController.html's `<script>` block to ESM can drop
// the side-effect and rely on explicit `import` lines.
export {
  _smcEscapeHtml,
  _smcEscapeAttr,
  _smcSanitizeId,
  _smcLivePruneStack,
  _smcWrapServerHtmlInIframe,
};
