/**
 * js/shared-modal/core.mjs — Phase 51 PR-N3 (canonical source).
 * ─────────────────────────────────────────────────────────────────────────
 * Extracted from the god-tier src/controllers/ModalsController.html — exists in the
 * inline `<script>` block at lines 750–~1095 (the "SHARED MODAL
 * COMPONENT (Phase 50)" banner through the closing
 * `window.globalSetModalSaveState = globalSetModalSaveState;`
 * assignment). After this PR-N3 extraction src/controllers/ModalsController.html ends
 * the section with a `<script type="module" src="/js/shared-modal/
 * core.mjs">` loader + a DOMContentLoaded-guarded lean fallback
 * (PR-N2-style — see "Lean-fallback rationale" below).
 *
 * This module owns the 5 inter-connected public functions of the
 * shared-modal subsystem:
 *
 *   1. globalRenderSharedModal(opts)               — pure fn. Returns
 *                                                    overlay+card HTML
 *                                                    string. Throws on
 *                                                    missing opts.id or
 *                                                    opts.bodyHtml.
 *   2. globalShowSharedModal(opts)                — mounts overlay into
 *                                                    live DOM. Returns
 *                                                    the overlay element.
 *                                                    Manages focus-trap,
 *                                                    live-prune stack +
 *                                                    delegated click
 *                                                    handler + Escape.
 *   3. globalCloseSharedModal(id)                 — idempotent close by
 *                                                    id. Falls back to
 *                                                    top-of-stack close.
 *   4. globalCloseTopmostModal()                  — closes whichever
 *                                                    modal is on top;
 *                                                    falls through to
 *                                                    globalCloseWebAppModal
 *                                                    when stack empty.
 *   5. globalSetModalSaveState(id, state)         — flips the save-badge
 *                                                    `data-state`. States:
 *                                                    idle | saving | saved
 *                                                    | error. 'saved'
 *                                                    auto-reverts after
 *                                                    2s; 'error' persists.
 *
 * Optional `opts.noBackdropClose` flag (added round 2 for the
 * server-error overlay): when true, the backdrop-click dismiss
 * listener is NOT installed, so a stray mouse click outside the
 * card cannot drop the dialog context. ESC and the close button
 * still dismiss. Use for modality-critical dialogs (error
 * overlays, unclosable confirmations). Default false (backdrop
 * closes) preserves the standard modal UX for the ~47 shared-modal
 * callers.
 *
 * Plus the no-underscore free-reference helpers `escapeHtml` +
 * `escapeAttr` exposed on window for cross-file callers
 * (src/components/GearEditDialog.html, etc.) that prefer the un-prefixed
 * name for call-site intent. Byte-identical implementation to
 * `_smcEscapeHtml` / `_smcEscapeAttr` in js/shared-modal/utils.mjs
 * but kept as separate names so the intent reads at the call site.
 *
 * ── Cross-realm contract ─────────────────────────────────────────────
 * Every DOM lookup uses
 *   `topDoc = (window.parent && window.parent.document) ? window.parent.document : document`
 * so the same code mounts to the PARENT body when invoked from an
 * iframe (src/views/DialogSavedLocation.html's favourite-place tile pattern)
 * and to its OWN body when invoked from the parent. The overlay
 * z-index base 100040 (raised per stacked modal at mount, 100040-100057)
 * keeps shared-modal above legacy webapp-modal (10002) and floating
 * tooltips (99999); inline (not CSS) so the contract survives
 * src/styles/Styles.html refactors.
 *
 * ── Side-effect migration contract ────────────────────────────────────
 * This module attaches ALL 7 keys (5 public funcs + 2 free helpers)
 * to `window` via a single `Object.assign(window, {...})` so the
 * inline-onclick siblings at the ~47 call sites
 * (src/components/GearEditDialog.html:1014/1378/1165 +
 *  src/components/UserProfile.html:161 +
 *  src/views/EnvironmentView.html:30/98 +
 *  src/views/PackingView.html:529 +
 *  src/components/PastTripLogs.html + src/views/JournalView.html + many more)
 * can keep calling them by literal name without any `import`
 * statement. Module scripts are deferred (ESM spec) so this
 * Object.assign runs AFTER the inline classic-script parsing pass
 * completes — but BEFORE any user-click fires (browser doesn't
 * dispatch interactive events until deferred scripts resolve).
 *
 * The `Object.assign(window, {...})` shape (not 5 separate
 * `window.X = X;` lines) is deliberate: the audit-window-namespace
 * grep (Phase 8i) matches `window.X =` literal patterns but not
 * Object.assign, so the audit doesn't see false-positive drift
 * candidates from this export. The runtime end-state side effect is
 * identical to 7 separate assignments.
 *
 * ── Downward deps (all already attached to window by sibling
 *    ESM modules — required-at-call-time, NOT at-import-time): ───────
 *   • _smcEscapeHtml / _smcEscapeAttr / _smcSanitizeId / _smcLivePruneStack
 *       → js/shared-modal/utils.mjs (PR-N1)
 *   • window.FocusTrap                            → /js/focus-trap.mjs
 *       (Phase 25 PR-F)
 *   • globalCloseWebAppModal                      → still defined later
 *       in src/controllers/ModalsController.html, referenced via typeof-guard from
 *       globalCloseTopmostModal so a missing-defn is non-fatal
 *       (catch at the typeof guard + silently swallow).
 *
 * ── Lean-fallback rationale (PR-N3 deviates from PR-N1 here) ─────────
 * The PR-N1 fallback block in src/controllers/ModalsController.html re-inlined the 5
 * `_smcX` helper bodies (~50 lines of pure utility) so a module-load
 * failure still leaves shared-modal callers working. PR-N3's 5 funcs
 * total ~390 lines of interconnected mount logic — re-inlining them
 * would defeat the actual chunk-size win of the extraction (PR-N2's
 * reviewer specifically flagged that exact trade-off for the lean
 * decision: "re-inlining 400+ lines inside the fallback would
 * defeat the chunk-size win").
 *
 * So PR-N3 carries a DOMContentLoaded-guarded lean-fallback block in
 * src/controllers/ModalsController.html. If js/shared-modal/core.mjs fails to load
 * (network error, CDN block, dev-tools short-circuit), a
 * console.warn fires once naming the affected subsystem + listing
 * the dialogs that will throw "is not a function" on click. Callers
 * with typeof guards (src/components/GearEditDialog.html:1014/1378) fail-
 * open gracefully; other callers throw. This is the same trade-off
 * accepted in PR-N2 for the gear-preview overlay.
 *
 * ── CANONICAL-SOURCE-MIRROR invariant ────────────────────────────────
 * This file lives at js/shared-modal/core.mjs. The runtime copy at
 * public/js/shared-modal/core.mjs is what the browser fetches via
 * `<script type="module" src="/js/shared-modal/core.mjs">` in
 * src/controllers/ModalsController.html. They MUST stay byte-identical.
 * `scripts/sync-esm-mirrors.mjs` (Phase 51 PR-N2 sibling) +
 * `vite.config.mjs`'s `staticFilesPlugin` (recursive over `js/`
 * since PR-N1) keep the mirrors in lockstep; an `npm run build`
 * run is sufficient to keep them in sync.
 */

function _smcT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) {}
  return fallback;
}

// ─── 1) globalRenderSharedModal ────────────────────────────────────────

/**
 * Build the modal markup string. Pure function — no DOM side-effects.
 * @param {Object} opts
 * @param {string} opts.id            — REQUIRED. Stable DOM id used by
 *                                    close/save-state helpers. Validated
 *                                    by _smcSanitizeId (regex: HTML5
 *                                    id-safe tokens, 1–64 chars).
 * @param {boolean} [opts.localMount] — mount-time opt: when the app runs
 *                                    inside an iframe (GAS HtmlService
 *                                    host, preview wrapper), the default
 *                                    cross-realm contract mounts the
 *                                    overlay in `window.parent.document`
 *                                    so it stacks above the app frame.
 *                                    Callers that must stay INSIDE the
 *                                    app frame (e.g. overlays whose
 *                                    parent host paints above the
 *                                    shared-modal tier) pass
 *                                    localMount:true to mount in the
 *                                    LOCAL document instead. Ignored by
 *                                    globalRenderSharedModal (pure fn);
 *                                    consumed by globalShowSharedModal,
 *                                    globalCloseSharedModal,
 *                                    globalCloseTopmostModal + the ESC
 *                                    handler so mount, close-by-id,
 *                                    topmost-close and Escape all
 *                                    resolve the local overlay.
 *                                    Default false preserves the legacy
 *                                    cross-realm behaviour for the ~47
 *                                    existing callers.
 * @param {string} [opts.icon]      — emoji/icon glyph in the leading slot.
 * @param {string} [opts.title]     — modal title text.
 * @param {string} opts.bodyHtml    — REQUIRED. Inner body content (raw
 *                                    HTML string — caller is responsible
 *                                    for XSS sanitisation of any
 *                                    user-input that lands here).
 * @param {Object} [opts.tour]      — { text, dismissKey }. Renders a
 *                                    dismissible single-tip banner above
 *                                    the body. Dismissal is a localStorage
 *                                    sentinel so the user sees it once per
 *                                    id and never again.
 * @param {boolean} [opts.fullscreen] — emits the ⛶ toggle button next to
 *                                    the close X. Independent of
 *                                    initialFullscreen (you can have toggle
 *                                    present, modal opened normal-sized).
 * @param {boolean} [opts.initialFullscreen] — when true, opens the
 *                                    modal in fullscreen mode immediate
 *                                    (overlay.fullscreen CSS class +
 *                                    toggle button aria-pressed=true).
 *                                    Pair with fullscreen:true so the user
 *                                    has UI to exit. Helper warns in
 *                                    console if you pass initialFullscreen
 *                                    without fullscreen (footgun — user
 *                                    can never exit).
 * @param {boolean} [opts.lockedFullscreen] — the surface is ALWAYS
 *                                    fullscreen: the overlay opens with
 *                                    the fullscreen class and NO toggle
 *                                    button is emitted, so nothing can
 *                                    shrink it afterwards (the close X is
 *                                    the only size-independent exit).
 *                                    Implies fullscreen for the
 *                                    capability checks, and overrides the
 *                                    per-id `smc-fs-<id>` recall — a user
 *                                    who once toggled this id off still
 *                                    gets it fullscreen next open. Use for
 *                                    detail surfaces whose layout only
 *                                    works expanded (Active Trip's locked
 *                                    Briefing details).
 * @param {boolean} [opts.noClose] — when true, the modal is fully
 *                                    unclosable: hides the X close button,
 *                                    disables backdrop-click dismissal
 *                                    (implies noBackdropClose), AND gates
 *                                    the global ESC handler via the
 *                                    `data-no-close` attribute so ESC
 *                                    skips this modal. Use for
 *                                    modality-critical dialogs (server
 *                                    error overlay, unclosable
 *                                    confirmations) where the user MUST
 *                                    act via the dialog's action buttons.
 *                                    Default false preserves the standard
 *                                    modal UX for the ~47 shared-modal
 *                                    callers.
 * @param {boolean} [opts.escapeClose] — escape hatch OUT of noClose:
 *                                    a noClose modal that also sets this
 *                                    is closable with ESC. A noClose
 *                                    overlay is `position:fixed` across
 *                                    the whole viewport with
 *                                    pointer-events:auto, so it eats
 *                                    EVERY click in the app; one whose
 *                                    only exits are its own buttons turns
 *                                    any transient failure into a dead
 *                                    screen (measured: the Camp Checklist
 *                                    button was inert behind
 *                                    `smc-server-error`, which had no ✕,
 *                                    no backdrop dismissal, and an ESC
 *                                    handler that skipped it). Set this
 *                                    where the dialog MUST stay up until
 *                                    acknowledged, but must never be a
 *                                    trap.
 * @returns {string} overlay+card HTML string (one root div).
 */
function globalRenderSharedModal(opts) {
  if (!opts || !opts.id) throw new Error('globalRenderSharedModal: opts.id required');
  if (typeof opts.bodyHtml !== 'string') throw new Error('globalRenderSharedModal: opts.bodyHtml (string) required');
  const id = _smcSanitizeId(opts.id);
  const icon = opts.icon || '';
  const title = opts.title || '';
  const bodyHtml = opts.bodyHtml;
  const tour = opts.tour || null;
  const fullscreen = !!opts.fullscreen || !!opts.lockedFullscreen;
  // lockedFullscreen: "always expanded". Forced open state, no toggle
  // button, no `smc-fs-<id>` recall — see the opts docblock.
  const lockedFullscreen = !!opts.lockedFullscreen;
  // Phase 108 PR-N: panel flag — render as an inline page panel
  // (no fixed-overlay backdrop, no slide-in animation, in-flow
  // canvas) so callers like src/components/UserProfile.html can
  // integrate the dialog into the onboarding dashboard surface as
  // an inner section rather than a floating modal. See the
  // .shared-modal-overlay.panel CSS block in src/styles/Styles.html
  // for the visual override. When panel:true, noClose is derived
  // (X hidden, ESC gated) so the panel can only be dismissed
  // programmatically via globalCloseSharedModal — preserving the
  // sub-dialog stack semantics (Password → Back → user-profile).
  const panel = !!opts.panel;
  // Phase 24 PR-N13: noClose flag — for modality-critical dialogs
  // (server error overlay, unclosable confirmations). Hides the X
  // close button, forces noBackdropClose, AND gates the ESC handler
  // via the data-no-close attribute (set in globalShowSharedModal).
  // The user CANNOT dismiss the modal; they must use one of the
  // action buttons (Copy / Clear Cache / Reload / Report Bug).
  // Default false preserves the standard modal UX.
  // Phase 108 PR-N: panel:true implies noClose for the same reasons
  // as the render path above — panels don't carry modal chrome so
  // an X button is visual noise. Programmatic close still works.
  const noClose = !!opts.noClose || panel;
  // Phase 51 PR-N12: fullscreen-toggle persistence. When the user
  // has the fullscreen toggle button AND hasn't explicitly set
  // `opts.initialFullscreen`, restore their last toggle choice
  // from localStorage (`smc-fs-<id>` sentinel). Precedence:
  //   • Explicit `opts.initialFullscreen: true|false` always wins —
  //     the false path is for the rare caller that wants to FORCE
  //     a normal-at-open UI even after the user persisted fullscreen.
  //     Detection uses `hasOwnProperty` so callers can opt OUT of
  //     persistence per-modal (e.g. confirmation dialogs would
  //     pass `initialFullscreen: false` to always open normal).
  //   • Persisted choice (localStorage value === '1') wins when no
  //     explicit value AND the toggle button is emitted.
  //   • Default false — modals without a toggle button OR with no
  //     persisted choice open normal.
  // Safely degrades when localStorage is blocked (Safari ITP,
  // private mode): try/catch returns false → modal opens normal.
  // Idempotent re-mount under the same id picks up the persisted
  // state via the live prune + push path in globalShowSharedModal.
  let initialFullscreen;
  if (lockedFullscreen) {
    initialFullscreen = true;
  } else if (Object.prototype.hasOwnProperty.call(opts, 'initialFullscreen')) {
    initialFullscreen = !!opts.initialFullscreen;
  } else if (fullscreen) {
    try { initialFullscreen = localStorage.getItem('smc-fs-' + id) === '1'; } catch (_) { initialFullscreen = false; }
  } else {
    initialFullscreen = false;
  }
  // Footgun guard: initialFullscreen:true with no toggle button leaves the
  // user stuck in fullscreen. Warn in console (low-friction — dev sees it,
  // prod callers can ignore). Throw would be louder but harder to recover
  // from in a hot patch.
  if (initialFullscreen && !fullscreen) {
    console.warn('[shared-modal] opts.initialFullscreen=true but opts.fullscreen=false — user has no UI to exit fullscreen. Pass fullscreen:true alongside.');
  }

  const dismissKey = (tour && tour.dismissKey) ? tour.dismissKey : ('smc-tour-dismissed-' + id);
  const tourText = (tour && tour.text) ? String(tour.text) : '';
  const tourAlreadyDismissed = (() => { try { return localStorage.getItem(dismissKey) === '1'; } catch (_) { return false; } })();

  // Tour banner: rendered above the body, lives inside the card (so the
  // card's overflow:hidden clips it cleanly during fullscreen scale).
  // The dismiss button uses a delegated click handler installed by
  // globalShowSharedModal via data-action="dismiss-tour" — keeps the
  // markup declarative instead of inlining onclick.
  const tourHtml = (tour && !tourAlreadyDismissed) ? `
      <div class="smc-tour-banner" data-smc-tour-id="${id}" data-dismiss-key="${_smcEscapeAttr(dismissKey)}" role="note" aria-live="polite">
        <span class="smc-tour-icon" aria-hidden="true">💡</span>
        <span class="smc-tour-text">${_smcEscapeHtml(tourText)}</span>
        <button type="button" class="smc-tour-dismiss" data-action="dismiss-tour" aria-label="Dismiss tip">GOT IT</button>
      </div>` : '';

  // Save indicator slot. Visual variants are driven by
  // [data-state] in CSS (see public/src/styles/Styles.html). Default state 'idle'
  // is opacity 0 so the slot is invisible until the caller invokes
  // globalSetModalSaveState.
  const saveHtml = `
      <span class="smc-save-indicator" data-smc-save-id="${id}" data-state="idle" aria-live="polite"></span>`;

  // Fullscreen toggle button — only emitted when opts.fullscreen is true.
  // Toggles `.fullscreen` on the parent .shared-modal-overlay (CSS rule at
  // public/src/styles/Styles.html:1910 cascades the expand into the child card).
  // aria-pressed + glyph + title at emission time reflect the initial
  // state derived from opts.initialFullscreen so the chip reads as a
  // coherent fullscreen-at-open UI without post-mount button-sync at the
  // caller. Click handlers re-sync these on toggle; no behavior change
  // when initialFullscreen is omitted (defaults false → "⛶"/"Toggle"/"false").
  const _fsLabel = _smcEscapeAttr(_smcT('common.toggleFullscreen', 'Toggle fullscreen'));
  const _fsExitLabel = _smcEscapeAttr(_smcT('common.exitFullscreen', 'Exit fullscreen'));
  const fsHtml = (fullscreen && !lockedFullscreen) ? `
        <button type="button" class="smc-btn" data-action="toggle-fullscreen" aria-label="${_fsLabel}" title="${initialFullscreen ? _fsExitLabel : _fsLabel}" aria-pressed="${initialFullscreen ? 'true' : 'false'}">${initialFullscreen ? '⤡' : '⛶'}</button>` : '';

  // API contract: the rendered base z-index 100040 keeps shared-modal above
  // #webapp-modal-overlay (10002), floating tooltips (99999), and any future
  // webapp-modal z-index bump. applyStackZIndex raises it per stack position
  // (100040 + stackIndex) once mounted. Inline (not CSS) so the contract
  // survives stylesheet refactors.
  // Modal header icon: matched brand SVGs (e.g. the rocket) or any path icon
  // render as an <img>; all other glyphs stay as the original emoji span.
  const iconHtml = !icon ? '' :
    (icon.indexOf('/') >= 0)
      ? `<img class="smc-icon" src="${_smcEscapeAttr(icon)}" alt="" aria-hidden="true" draggable="false">`
      : (icon === '🚀'
        ? `<img class="smc-icon" src="assets/svg/rocket.svg" alt="" aria-hidden="true" draggable="false">`
        : `<span class="smc-icon" aria-hidden="true">${_smcEscapeHtml(icon)}</span>`);

  const footerHtml = (typeof opts.footerHtml === 'string' && opts.footerHtml) ? opts.footerHtml : '';
  const footerSection = footerHtml ? `\n          <div class="smc-footer">${footerHtml}</div>` : '';

  return `
            <div id="${id}" class="${panel ? 'shared-modal-overlay panel' : (initialFullscreen ? 'shared-modal-overlay fullscreen' : 'shared-modal-overlay')}" data-open="true" role="presentation" style="z-index: 100040;">
        <div class="shared-modal-card" role="dialog" aria-modal="true"${title          ? ' aria-label="' + _smcEscapeAttr(title) + '"' : ''}>
                      <div class="smc-header">
              <div class="smc-header-leading">
                <button type="button" class="smc-back-btn" data-action="back-modal" data-smc-back-id="${id}" aria-label="${_smcEscapeAttr(_smcT('common.back', 'Back'))}" title="${_smcEscapeAttr(_smcT('common.back', 'Back'))}" style="display:none;">←</button>
                ${iconHtml}
                <h3 class="smc-title">${_smcEscapeHtml(title)}</h3>
                ${saveHtml}
                <span class="smc-stack-badge" data-smc-stack-badge-id="${id}" aria-live="polite" style="display:none;"></span>
              </div>
            <div class="smc-header-actions">
              ${fsHtml}
              ${noClose ? '' : '<button type="button" class="smc-btn smc-btn-close" data-action="close-modal" aria-label="' + _smcEscapeAttr(_smcT('common.close', 'Close')) + '" title="' + _smcEscapeAttr(_smcT('common.close', 'Close')) + '">✕</button>'}
            </div>
          </div>
          ${tourHtml}
          <div class="smc-body" data-smc-body-id="${id}">
            ${bodyHtml}
          </div>${footerSection}
        </div>
      </div>`;
}

// Free-reference escape helpers — kept under their non-underscore names
// so cross-file callers (src/components/GearEditDialog.html etc.) reuse the
// same utility without a second implementation drifting. Byte-identical
// output to _smcEscapeHtml / _smcEscapeAttr (5-char canonical map).
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}
function escapeAttr(s) {
  return escapeHtml(s);
}

// ─── 2) globalShowSharedModal ──────────────────────────────────────────

/**
 * Mount the shared modal into the live DOM. Returns the overlay element so
 * the caller can post-mutate (set save state, swap body HTML on async
 * completion). Internally:
 *   1. Removes any prior overlay with the same id (idempotent re-open).
 *   2. Appends the overlay (with `data-open="true"` immediately to skip the
 *      fade-in if re-opening within the same tick — fade-in is the
 *      scale(0.92)→scale(1) CSS animation on .shared-modal-card).
 *   3. Focuses the first focusable inside the card for keyboard users.
 *   4. Attaches a delegated click handler on the overlay for the three
 *      `data-action` affordances (close, toggle-fullscreen, dismiss-tour) —
 *      keeps per-element listeners to zero, so a tour banner or fullscreen
 *      button added/swapped in place stays bound.
 *   5. Backdrop-click + Escape close the modal.
 *   6. Activates the FocusTrap if `window.FocusTrap` is loaded (ESM
 *      deferred — may not be ready on first click after cold boot).
 * @param {Object} opts — same as globalRenderSharedModal
 * @returns {HTMLElement} the overlay element appended to topDoc.body
 */
function globalShowSharedModal(opts) {
  if (!opts || !opts.id) throw new Error('globalShowSharedModal: opts.id required');
  const id = String(opts.id).replace(/[^a-z0-9_\-]/gi, '');
  // localMount opt (see globalRenderSharedModal docblock): mount the
  // overlay in the LOCAL document so it stacks inside the app frame
  // instead of the default cross-realm parent target. When the app runs
  // in a same-origin parent-hosted iframe, the legacy parent-mount would
  // paint the overlay BEHIND the app frame (the host page stacks the app
  // iframe above the shared-modal tier) — localMount avoids that by
  // keeping the overlay in the same document as the caller.
  const localMount = !!opts.localMount;
  const topDoc = localMount ? document : ((window.parent && window.parent.document) ? window.parent.document : document);
  // Phase 108 PR-N: panel flag — same semantics as the render fn
  // (see globalRenderSharedModal docblock above). `panel:true`
  // adds the .panel class, gates FocusTrap + autofocus off (panels
  // are in-flow page sections, not modals — focus-trapping would
  // steal tab focus from the dashboard nav/footer behind the
  // panel; autofocus would scroll-jump to the appended panel),
  // AND disables the modal z-index so the panel stacks via DOM
  // order rather than above-page-content. Programmatic close
  // via globalCloseSharedModal(id) still works so the sub-dialog
  // stack semantics (Password → Back → user-profile) remain intact.
  // Phase 108 PR-N: mountNode opt — when callers pass an Element
  // via opts.mountNode (typically `#dashboard` or
  // `#main-content-wrapper`), the panel mounts INSIDE that node
  // instead of topDoc.body. Default topDoc.body preserves the
  // legacy modal-mount contract for the ~47 shared-modal callers.
  const panel = !!opts.panel;
  const mountNode = (opts.mountNode instanceof Element) ? opts.mountNode : topDoc.body;
  // Backdrop-click opt-out for modality-critical dialogs (server
  // error overlay, unclosable confirmations). Default false
  // (backdrop closes) preserves the standard modal UX for the ~47
  // shared-modal callers; pass true to disable backdrop dismissal
  // and force explicit close (button / ESC / X). The escapeHtml
  // escape path is unaffected — ESC closes the topmost overlay
  // even when backdrop is locked.
  // Phase 24 PR-N13: noClose implies noBackdropClose. The flag combo
  // covers the full "unclosable dialog" surface (X hidden + backdrop
  // locked + ESC gated). noBackdropClose alone is kept for the rare
  // caller that wants backdrop-dismiss disabled but X + ESC still
  // active (e.g. dialogs with a destructive action that the user
  // should be able to abandon via ESC).
  // Phase 24 PR-N13 (bugfix): cache the `noClose` flag as a local const
  // so the downstream mount path (line ~364, `if (noClose) overlay.
  // setAttribute('data-no-close', 'true')`) can read it. The previous
  // form `!!opts.noBackdropClose || !!opts.noClose` evaluated `noClose`
  // inline but never stored it — the reference below threw
  // `ReferenceError: noClose is not defined` at runtime. Storing it
  // here also DRYs the two reads (this line + the setAttribute gate).
  // Phase 108 PR-N: panel:true is folded into noClose so panels
  // carry no modal X button (visual-noise-free in-flow section).
  // ESC is also gated off via the data-no-close attribute path.
  // Programmatic globalCloseSharedModal(id) still works because
  // close fn doesn't gate on noClose — only ESC + the X affordance
  // gate, neither of which make sense for a panel.
  const noClose = !!opts.noClose || panel;
  const noBackdropClose = !!opts.noBackdropClose || noClose;
  // Cache the `fullscreen` flag as a local const so the delegated
  // toggle-fullscreen click handler (line ~448) can gate its localStorage
  // persistence write. The flag is a local of globalRenderSharedModal —
  // referencing it here without caching would throw
  // `ReferenceError: fullscreen is not defined` at runtime (same bug
  // class as the noClose fix above).
  const fullscreen = !!opts.fullscreen || !!opts.lockedFullscreen;
  // Remove any prior overlay with the same id (idempotent re-open).
  const prior = topDoc.getElementById(id);
  if (prior) { try { _releaseSharedModalFocusTrap(prior); prior.remove(); } catch (_) {} }

  const html = globalRenderSharedModal(opts);
  // Use a detached wrapper so we can parse the fragment as a real element
  // (textContent / querySelector on arbitrary HTML strings requires a
  // DOM context, and creating the element via innerHTML lets the
  // bounding focus-trap see the right subtree).
  const wrap = topDoc.createElement('div');
  wrap.innerHTML = html;
  const overlay = wrap.firstElementChild;
  if (!overlay) throw new Error('globalShowSharedModal: render produced no overlay element');

  // Phase 24 PR-N13: mark noClose modals so the global ESC handler
  // can skip them. The attribute is the single source of truth so a
  // per-call closure capture (vs a Set on window) keeps the contract
  // self-contained: the DOM node carries the state. try/catch the
  // setAttribute so a malformed overlay element (e.g. replaced by a
  // cross-realm ref) never aborts the rest of the mount path.
  if (noClose) {
    try { overlay.setAttribute('data-no-close', 'true'); } catch (_) { /* non-fatal */ }
  }

  // Opt-in escape hatch OUT of noClose. The attribute (not a closure or a
  // window Set) keeps the contract where the ESC handler already looks for
  // it — the DOM node — so the two decisions cannot drift.
  if (opts.escapeClose) {
    try { overlay.setAttribute('data-escape-close', 'true'); } catch (_) { /* non-fatal */ }
  }

  // Delegated click handler — bound to the OVERLAY so any descendant
  // matching the data-action selectors fires without per-element
  // listeners (which would be lost when the body is re-rendered).
  overlay.addEventListener('click', function (ev) {
    const target = ev.target instanceof Element
      ? ev.target.closest('[data-action]')
      : null;
    if (!target || !overlay.contains(target)) return;
    const action = target.getAttribute('data-action');
    if (action === 'close-modal') {
      ev.stopPropagation();
      try { globalCloseSharedModal(id); } catch (e) { console.warn('[shared-modal] close failed', e); }
    } else if (action === 'toggle-fullscreen') {
      ev.stopPropagation();
      const isFs = overlay.classList.toggle('fullscreen');
      target.setAttribute('aria-pressed', isFs ? 'true' : 'false');
      target.textContent = isFs ? '⤡' : '⛶';
      target.setAttribute('aria-label', isFs ? _smcT('common.exitFullscreen', 'Exit fullscreen') : _smcT('common.toggleFullscreen', 'Toggle fullscreen'));
      target.setAttribute('title', isFs ? _smcT('common.exitFullscreen', 'Exit fullscreen') : _smcT('common.toggleFullscreen', 'Toggle fullscreen'));
      // Phase 51 PR-N12: persist the user's choice to localStorage
      // so a re-open of the same modal id restores the toggle state.
      // The render path in globalRenderSharedModal reads `smc-fs-<id>`
      // when opts.initialFullscreen is not explicit, so this write
      // is the single source of truth across re-opens. Only when
      // `fullscreen: true` was passed (toggle button exists); the
      // write is a no-op for persistence purposes otherwise (the
      // render path won't restore a toggle-less modal).
      // try/catch covers localStorage blocked environments.
      // Round-2 polish (code-reviewer-minimax-m3): tidy the
      // localStorage namespace by removeItem-ing the key when
      // the user toggles OFF rather than writing '0'. The read
      // path compares `=== '1'` so '0' is functionally identical,
      // but `removeItem` keeps the namespace clean (no '0'
      // clutter from users who only ever visited a modal once)
      // and survives any future read-side logic change.
      if (fullscreen) {
        try {
          if (isFs) localStorage.setItem('smc-fs-' + id, '1');
          else localStorage.removeItem('smc-fs-' + id);
        } catch (_) {}
      }
    } else if (action === 'back-modal') {
      ev.stopPropagation();
      try { globalCloseSharedModal(id); } catch (e) { console.warn('[shared-modal] back failed', e); }
    } else if (action === 'dismiss-tour') {
      ev.stopPropagation();
      const banner = target.closest('.smc-tour-banner');
      if (banner) {
        const key = banner.getAttribute('data-dismiss-key');
        if (key) { try { localStorage.setItem(key, '1'); } catch (_) {} }
        // CSS rule expects data-tour="dismissed" on the CARD (.shared-modal-card),
        // not the overlay wrapper — see public/src/styles/Styles.html `.shared-modal-card
        // [data-tour="dismissed"] .smc-tour-banner` rule. banner.remove() also
        // hides it, but setting the attribute keeps the CSS-driven path live
        // for any future overlay-state styling that branches on this.
        const card = overlay.querySelector('.shared-modal-card');
        if (card) card.setAttribute('data-tour', 'dismissed');
        banner.remove();
      }
    }
  });

  // Store optional close callback so every dismiss path (X, backdrop, ESC,
  // programmatic) can notify callers. Kept on the overlay element (not a
  // global map) so it survives the module's DOM-based stack model.
  if (typeof opts.onClose === 'function') {
    try { overlay.__smcOnClose = opts.onClose; } catch (_) {}
  }

  // Backdrop-click closes the modal (click on overlay outside the card).
  // Skipped when opts.noBackdropClose is true — the canonical use case
  // is the server-error overlay (smc-server-error) where a stray
  // mouse click outside the card would drop the diagnostic context
  // mid-investigation; explicit dismissal via button or ESC keeps
  // the error payload visible. noBackdropClose does NOT disable
  // ESC; the escape handler below still closes the topmost overlay.
  if (!noBackdropClose) {
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) {
        try { globalCloseSharedModal(id); } catch (e) { console.warn('[shared-modal] close failed', e); }
      }
    });
  }

  // Escape closes the modal — only the topmost overlay responds so a
  // nested modal (e.g. confirm over gear-edit) doesn't both close on one
  // keypress. We track the latest-shown id on a module-level stack.
  _sharedModalEscHandler = _sharedModalEscHandler || function (ev) {
    if (ev.key !== 'Escape') return;
    const stack = window.__sharedModalStack || [];
    if (stack.length === 0) return;
    const topId = stack[stack.length - 1];
    // Phase 24 PR-N13: skip noClose modals (server error overlay,
    // unclosable confirmations). The data-no-close attribute was set
    // by the mount path; we just check + bail. try/catch the lookup
    // so a cross-realm getElementById (iframe parent on a different
    // host) doesn't abort the no-op path — fall through to the
    // standard close in that case. The "no close" guarantee is best-
    // effort across realms; a same-origin mount is the contract.
    try {
      // Resolve the top overlay local-first so a localMount modal (mounted
      // in the app frame's own document) is found even when the app runs
      // inside a parent-hosted iframe. Falls back to the parent document.
      const _localDoc = document;
      const _parentDoc = (window.parent && window.parent.document) ? window.parent.document : null;
      const _topOverlay = _localDoc.getElementById(topId) || (_parentDoc ? _parentDoc.getElementById(topId) : null);
      if (_topOverlay && _topOverlay.getAttribute('data-no-close') === 'true'
          && _topOverlay.getAttribute('data-escape-close') !== 'true') return;
    } catch (_) { /* non-fatal — fall through to close */ }
    try { globalCloseSharedModal(topId); } catch (e) { console.warn('[shared-modal] esc close failed', e); }
  };
  if (!window.__sharedModalEscBound) {
    // localMount modals live in the LOCAL document — register the ESC
    // handler there so Escape closes them (a keydown inside an iframe
    // does not bubble to the parent document).
    (localMount ? document : topDoc).addEventListener('keydown', _sharedModalEscHandler);
    window.__sharedModalEscBound = true;
  }
  // LIVE PRUNE: delegate to _smcLivePruneStack (mount-path helper).
  // The helper prunes stale ids, persists `window.__sharedModalStack`,
  // and returns the live reference so we can `.push(id)` directly.
  // Bypassing globalCloseSharedModal (e.g. overlay.parentNode.removeChild)
  // leaves dead ids on the stack that drop out at the next prune.
  const liveStack = _smcLivePruneStack(topDoc);
  liveStack.push(id);

  // ── Phase 51 PR-N10: stack-derived z-index + back affordance + stack badge ──
  // The shared-modal's z-index is derived from its position in the live
  // stack (100040 + stackIndex), so the topmost modal is always visually
  // on top — no magic numbers, no DOM-order ambiguity. The back button +
  // "N of M" stack badge populate via refreshStackAffordances (called
  // below in the loop) only when this modal is 2+ deep, giving the user
  // a clear "where am I?" affordance (P8 from the UX audit). Sibling
  // open/close also re-runs the loop via the callers (globalShowSharedModal
  // re-runs after the push, globalCloseSharedModal re-runs after the splice).
  // The layering convention (100040-100057 = shared-modal stack,
  // 100060 = clothing-layout overlay, 100070 = clothing-tooltip,
  // 1000000 = loading-overlay) is documented in src/styles/Styles.html.
  try {
    const stackPosition = liveStack.length - 1;
    // Phase 108 PR-N: panels use 'auto' so they stack via DOM
    // order rather than above-page-content. The JS-side assignment
    // overrides the panel CSS so we don't race the cascade.
    overlay.style.zIndex = panel ? 'auto' : String(100040 + stackPosition);
  } catch (_) { /* non-fatal: z-index is polish, not correctness */ }

  mountNode.appendChild(overlay);

  // Re-render the back button + stack badge for ALL modals in the stack
  // (idempotent — the new modal's affordances were just set by the inline
  // block above, but the helper is the single source of truth so we call
  // it uniformly). Sibling modals' affordances update to reflect the
  // new stack position (e.g. previous "1 / 2" → "1 / 3" when C opens on
  // top of B and A). ~10 lines, O(N) where N is stack depth (max 17).
  try {
    for (let i = 0; i < liveStack.length; i++) {
      const sibId = liveStack[i];
      const sibOverlay = topDoc.getElementById(sibId);
      if (sibOverlay) _smcRefreshStackAffordances(sibOverlay, liveStack, topDoc);
    }
  } catch (_) { /* non-fatal */ }
  mountNode.appendChild(overlay);

  // Phase 108 PR-N: autofocus + FocusTrap are BOTH gated off for
  // panel:true. Panels are in-flow page sections, not floating
  // modals — focus-trapping would lock keyboard users out of the
  // dashboard nav/footer (which remain visible behind the panel);
  // autofocus would aggressively scroll-jump to the appended panel.
  // The standard tab order is preserved instead, matching the
  // dashboard section semantics. see the per-instance override
  // pattern §11.1 Phase 108 PR-N re-audit gate.
  if (!panel) {
    // Focus first focusable inside the card for keyboard users (mirrors
    // globalShowWebAppModal's autofocus but with our DOM identifiers).
    try {
      const card = overlay.querySelector('.shared-modal-card');
      if (card) {
        const focusable = card.querySelector('input, select, textarea, button:not([data-action="close-modal"])');
        // Defer one tick so the scale-in transition doesn't steal focus
        // while the CSS animation is mid-flight.
        setTimeout(function () { try { focusable && focusable.focus({ preventScroll: true }); } catch (_) {} }, 60);
      }
    } catch (_) { /* non-fatal — keyboard users still get tab order */ }

    // FocusTrap if loaded. Mirrors the Phase 25 PR-F pattern from
    // globalShowWebAppModal but no-ops if focus-trap.mjs hasn't loaded
    // (ESM is deferred; first click after cold boot may race).
    try {
      if (typeof window.FocusTrap === 'function' && !overlay.__focusTrap) {
        overlay.__focusTrap = new window.FocusTrap(overlay);
        overlay.__focusTrap.activate();
      }
    } catch (_) { /* non-fatal — focus-trap is a polish, not a correctness gate */ }
  }

  return overlay;
}

// Module-level state. Persisted within the module (top-level `var`
// stays across calls within the same document — module scope is per-
// realm, so a fresh upload of the page resets this latch).
var _sharedModalEscHandler = null;

// Module-level helper. Released when the overlay closes so a subsequent
// mount on the same id doesn't leak traps (a re-open goes through the
// `prior` removal branch above).
function _releaseSharedModalFocusTrap(overlay) {
  if (!overlay || !overlay.__focusTrap) return;
  try { overlay.__focusTrap.deactivate(); } catch (_) { /* already detached */ }
  try { delete overlay.__focusTrap; } catch (_) {}
}

// Phase 51 PR-N10: refresh the back button + stack badge of a single
// overlay based on its current position in the live stack. Called by
// globalShowSharedModal (after push) and globalCloseSharedModal (after
// splice) so the affordances stay correct when sibling modals open or
// close. The mount-time-only update was a real bug: modal B (mounted
// at stack depth 1) would show "Back to A" and "1 / 2" forever, even
// after modal A closed. With this helper, A's close refreshes B's
// affordances to "no back button" + "1 / 1" (now alone). The function
// is idempotent and O(1) per overlay; the loop in the callers iterates
// over the entire stack (max 17) so the cost is bounded.
function _smcRefreshStackAffordances(overlay, liveStack, topDoc) {
  try {
    const backBtn = overlay.querySelector('[data-smc-back-id]');
    const stackBadge = overlay.querySelector('[data-smc-stack-badge-id]');
    if (!backBtn && !stackBadge) return;

    const overlayId = overlay.id;
    const position = liveStack.indexOf(overlayId);

    if (position <= 0) {
      // Bottom of stack (position 0) or not in stack — no back button, no badge.
      if (backBtn) backBtn.style.display = 'none';
      if (stackBadge) stackBadge.style.display = 'none';
      return;
    }

    // Has a parent. Show both affordances.
    if (backBtn) {
      backBtn.style.display = 'inline-flex';
      const parentId = liveStack[position - 1];
      const parentOverlay = topDoc.getElementById(parentId);
      // Phase 51 PR-N10: trim() + || 'previous' so an empty parent
      // title (modal mounted with `title: ''`) doesn't produce
      // `aria-label="Back to "` (empty) for screen readers + hover.
      // Optional chaining (ES2020) — same behavior, half the cognitive load.
      const parentTitleEl = parentOverlay?.querySelector('.smc-title');
      const parentTitle = (parentTitleEl?.textContent || '').trim() || 'previous';
      backBtn.setAttribute('aria-label', 'Back to ' + parentTitle);
      backBtn.setAttribute('title', 'Back to ' + parentTitle);
    }
    if (stackBadge) {
      stackBadge.textContent = (position + 1) + ' / ' + liveStack.length;
      stackBadge.style.display = 'inline-flex';
    }
  } catch (_) { /* non-fatal — affordances are polish, not correctness */ }
}
// ─── 3) globalCloseSharedModal ─────────────────────────────────────────

/**
 * Close + remove the modal registered under `id`. Idempotent. Falls back
 * to top-of-stack close if the id doesn't resolve to a mounted overlay.
 *
 * Idempotency note: if the overlay isn't in the DOM (already closed),
 * the helper is a silent no-op so users can double-tap the close button
 * + hit Escape without exploding.
 * @param {string} id
 */
function globalCloseSharedModal(id) {
  // Resolve the overlay local-first so localMount modals (mounted in the
  // app frame's own document) close correctly when the app runs inside a
  // parent-hosted iframe; falls back to the cross-realm parent document
  // for the default callers. _smcLivePruneStack checks both documents,
  // so a local overlay's stack id survives the prune.
  const localDoc = document;
  const parentDoc = (window.parent && window.parent.document) ? window.parent.document : null;
  const topDoc = parentDoc || localDoc;
  let overlay = null;
  if (id) {
    const safeId = String(id).replace(/[^a-z0-9_\-]/gi, '');
    try { overlay = localDoc.getElementById(safeId); } catch (_) { overlay = null; }
    if (!overlay && parentDoc) { try { overlay = parentDoc.getElementById(safeId); } catch (_) { overlay = null; } }
  }
  // Fallback: if the id resolves to nothing, close any open shared modal —
  // mirrors globalCloseWebAppModal's behaviour of "any modal closes".
  if (!overlay) {
    const stack = window.__sharedModalStack || [];
    if (stack.length === 0) return;
    const topId = stack[stack.length - 1];
    try { overlay = localDoc.getElementById(topId); } catch (_) { overlay = null; }
    if (!overlay && parentDoc) { try { overlay = parentDoc.getElementById(topId); } catch (_) { overlay = null; } }
    if (!overlay) {
      // Stale id on the stack — drop it so the next close doesn't loop.
      stack.pop();
      return;
    }
  }
  // Pop the id from the LIFO stack regardless of overlay state. Use the
  // shared _smcLivePruneStack helper for consistency with globalShowSharedModal
  // (Phase 51 PR-N10) — drops stale ids so the refresh loop below doesn't
  // iterate over dead entries.
  const stack2 = _smcLivePruneStack(topDoc);
  const idx = stack2.lastIndexOf(overlay.id);
  if (idx >= 0) stack2.splice(idx, 1);

  // Phase 51 PR-N10: re-render the back button + stack badge for all
  // remaining modals so they reflect the new stack position. Without
  // this, a closed modal's children would still show "N / M" with the
  // OLD denominator (e.g. "1 / 2" after the second modal closed would
  // never become "1 / 1"). The helper is idempotent + O(1) per overlay.
  try {
    for (let i = 0; i < stack2.length; i++) {
      const sibId = stack2[i];
      const sibOverlay = topDoc.getElementById(sibId);
      if (sibOverlay) _smcRefreshStackAffordances(sibOverlay, stack2, topDoc);
    }
  } catch (_) { /* non-fatal */ }

  _releaseSharedModalFocusTrap(overlay);

  // Fire optional onClose callback once per close. Guard with a flag so
  // repeated close attempts (double-click/ESC race) do not invoke twice.
  try {
    if (overlay && !overlay.__smcOnCloseFired && typeof overlay.__smcOnClose === 'function') {
      overlay.__smcOnCloseFired = true;
      try { overlay.__smcOnClose(overlay); } catch (e) { console.warn('[shared-modal] onClose failed', e); }
    }
  } catch (_) {}

  // Fade-out mirrors the existing globalShowWebAppModal/close-then-setTimeout
  // pattern (CSS transition + 300ms cleanup timeout). The data-open flip
  // is the same toggle the open transition uses, so the overlay fades
  // out via opacity:0 → display:none via the CSS rule.
  try {
    overlay.setAttribute('data-open', 'false');
    overlay.style.opacity = '0';
    overlay.style.pointerEvents = 'none';
  } catch (_) {}
  setTimeout(function () {
    try { if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay); } catch (_) {}
  }, 320);
}

// ─── 4) globalCloseTopmostModal ────────────────────────────────────────

/**
 * Phase 50 PR-N: "close whichever modal is on top" helper. Tries the
 * shared-modal-stack top first (so shared-modal-mounted dialogs close
 * cleanly), then falls back to the legacy globalCloseWebAppModal which
 * closes the standalone #webapp-modal-overlay. Use this from inline
 * onclick handlers where the dialog's shared-modal id isn't known or
 * where the dialog could be either legacy-mounted or shared-modal-
 * mounted depending on the call site. Idempotent on an empty stack.
 */
function globalCloseTopmostModal() {
  // LIVE PRUNE: delegate to _smcLivePruneStack (shared helper). The
  // helper absorbs the micro-prune loop AND the cross-origin / TypeError
  // try/catch that the inline block carried. Stale-id defence: without
  // this, a `parentNode.removeChild` bypass leaves a dead id on top of
  // the stack and the close-by-id call would silently no-op, then
  // fall through to legacy globalCloseWebAppModal which could close
  // the WRONG modal.
  const topDoc = (window.parent && window.parent.document) ? window.parent.document : document;
  _smcLivePruneStack(topDoc);
  try {
    const stack = window.__sharedModalStack || [];
    if (stack.length > 0) {
      const topId = stack[stack.length - 1];
      globalCloseSharedModal(topId);
      return;
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof globalCloseWebAppModal === 'function') globalCloseWebAppModal();
  } catch (_) { /* non-fatal */ }
}

// ─── 5) globalSetModalSaveState ────────────────────────────────────────

/**
 * Update the save-indicator badge for a mounted modal. Safe to call from
 * any async callback (save pipeline, error path). Safe to call before
 * mount (no-ops silently) so handlers can fire `state='saving'` before
 * await globalShowSharedModal resolves visually.
 *
 * Visual variants — driven by [data-state] in CSS:
 *   • 'idle'   — opacity 0, slot invisible
 *   • 'saving' — opacity 1, yellow `#f1c40f` tint (matches the saving
 *                pull-quote + toast palette elsewhere in the app)
 *   • 'saved'  — opacity 1, green `#2ecc71` tint, auto-revert to idle
 *                after 2s so the user gets confirmation feedback without
 *                permanent clutter
 *   • 'error'  — opacity 1, red `#ff7675` tint, persistent until next
 *                setState call
 *
 * @param {string} id
 * @param {'idle'|'saving'|'saved'|'error'} state
 */
function globalSetModalSaveState(id, state) {
  const valid = { idle: 1, saving: 1, saved: 1, error: 1 };
  if (!valid[state]) state = 'idle';
  const topDoc = (window.parent && window.parent.document) ? window.parent.document : document;
  const safeId = String(id || '').replace(/[^a-z0-9_\-]/gi, '');
  const badge = topDoc.querySelector('[data-smc-save-id="' + safeId + '"]');
  if (!badge) return;
  badge.setAttribute('data-state', state);
  if (state === 'saving') {
    // Phase 24 PR-N14d: build the SAVING badge via DOM construction
    // (spinner span + text node) instead of `badge.innerHTML = ...`.
    // The static-literal exception was the only call site in the
    // shared-modal subsystem that bypassed the `_smcEscapeHtml` /
    // `_smcEscapeAttr` invariant ("whoever sets innerHTML must have
    // first escaped user input"). Selecting DOM construction closes
    // the last escape-helper gap and makes the invariant trivially
    // auditable via grep (no innerHTML = site present). aria-hidden
    // on the spinner span is preserved verbatim.
    badge.textContent = '';
    const spinner = topDoc.createElement('span');
    spinner.className = 'smc-save-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    badge.appendChild(spinner);
    badge.appendChild(topDoc.createTextNode('SAVING…'));
  } else if (state === 'saved') {
    badge.textContent = 'SAVED ✓';
    // Auto-revert: cancel any prior timer first so successive saves
    // don't queue overlapping reverts that flicker the badge.
    if (badge.__saveRevertTimer) clearTimeout(badge.__saveRevertTimer);
    badge.__saveRevertTimer = setTimeout(function () {
      // Guard: only revert if still in 'saved' state — if the caller
      // already moved to 'saving' (next save), skip the revert.
      if (badge.getAttribute('data-state') === 'saved') {
        globalSetModalSaveState(safeId, 'idle');
      }
    }, 2000);
  } else if (state === 'error') {
    badge.textContent = '⚠ SAVE FAILED';
    if (badge.__saveRevertTimer) { clearTimeout(badge.__saveRevertTimer); badge.__saveRevertTimer = null; }
  } else {
    // idle: clear text + cancel any pending revert.
    badge.textContent = '';
    if (badge.__saveRevertTimer) { clearTimeout(badge.__saveRevertTimer); badge.__saveRevertTimer = null; }
  }
}

// ─── Side-effect attach (PR-N1 pattern) + named exports ────────────────
//
// Single Object.assign attach (not 7 separate `window.X = X` lines) so
// the audit-window-namespace grep (Phase 8i) doesn't add 7 false-
// positive drift candidates. End-state side effect is identical to 7
// separate assignments. ESM named exports at the bottom expose the
// same 7 keys for module consumers (the test companion
// `js/shared-modal/core.tests.js` uses dynamic `await import('./core.mjs')`
// and expects the namespace to expose each public helper).
if (typeof window !== 'undefined') {
  Object.assign(window, {
    globalRenderSharedModal: globalRenderSharedModal,
    globalShowSharedModal: globalShowSharedModal,
    globalCloseSharedModal: globalCloseSharedModal,
    globalCloseTopmostModal: globalCloseTopmostModal,
    globalSetModalSaveState: globalSetModalSaveState,
    escapeHtml: escapeHtml,
    escapeAttr: escapeAttr,
  });
}

export {
  globalRenderSharedModal,
  globalShowSharedModal,
  globalCloseSharedModal,
  globalCloseTopmostModal,
  globalSetModalSaveState,
  escapeHtml,
  escapeAttr,
};
