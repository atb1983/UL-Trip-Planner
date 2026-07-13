/**
 * src/presenters/SavedLocationsPresenter.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * Manages the UI configuration and data preparation for the Favourite
 * Locations Dialog. The HtmlService call is preserved unchanged: gas-shim
 * routes `globalThis.HtmlService.createTemplateFromFile(...)` to
 * server.js's `renderTemplate()`, which knows how to evaluate the
 * `<?!= isSelectionDisabled ?>` scriptlet and read the .html from disk.
 * So at the .mjs layer the call is still the same as in the classic
 * version — the migration is purely a module-format change.
 *
 * Backwards compat: server.js mirrors the export onto both `context.X`
 * and `globalThis.X` so the un-migrated AppGlobals.js (still classic-
 * script) can keep calling `SavedLocationsPresenter.getDialogConfig(...)`
 * without any code change.
 *
 * Runtime hole fix: the original classic-script code referenced
 * `ErrorHandler` (which lived in AppGlobals.js via V8's const-leak
 * across vm.runInContext calls in the same context). After migration
 * to .mjs, files evaluate OUTSIDE the VM and const-leak doesn't apply.
 * AppGlobals.js is also empty at HEAD, so the const doesn't exist
 * anywhere. We inline a minimal ErrorHandler here — the call shape
 * (returns { html, title } on success, structured error on failure) is
 * preserved so the dialog-rendering code path doesn't change.
 */

/**
 * Minimal ErrorHandler replacement. In the original GAS code this lived
 * in AppGlobals.js as `const ErrorHandler = { format: e => ... }` and
 * was reachable by the classic-script SavedLocationsPresenter.js via
 * V8's cross-script const-leak. Now that we're .mjs we can't rely on
 * that, so we define it locally. The shape is the same: { html, title }
 * for the success path and { error: true, message, html, title } for
 * failures, so the call site is unchanged.
 */
const ErrorHandler = {
  /**
   * Converts a thrown error into the same { html, title } shape that
   * the success path returns. The dialog renderer treats both shapes
   * uniformly, so an error becomes a visible error banner inside the
   * modal body.
   * @param {Error|string} e
   * @returns {{error: true, message: string, html: string, title: string}}
   */
  format(e) {
    const message = (e && e.message) || String(e);
    const safe = message.replace(/</g, '&lt;').replace(/"/g, '&quot;');
    return {
      error: true,
      message,
      html: `<div class="error-banner" style="padding:20px;color:#c0392b;text-align:center;font-family:Inter,system-ui,sans-serif;">⚠️ ${safe}</div>`,
      title: 'Error'
    };
  }
};

export const SavedLocationsPresenter = {
  /**
   * Generates the configuration for the Favourite Locations modal.
   * @param {boolean} isSelectionDisabled - Whether the 'Select' functionality should be suppressed.
   * @returns {Object} Configuration object containing the HTML content and metadata.
   */
  getDialogConfig(isSelectionDisabled = false) {
    try {
      const template = HtmlService.createTemplateFromFile('src/views/DialogSavedLocation');
      template.isSelectionDisabled = isSelectionDisabled;

      return {
        html: template.evaluate().getContent(),
        title: isSelectionDisabled ? '📍 MANAGE FAVOURITE LOCATIONS' : '🧭 SELECT DESTINATION'
      };
    } catch (e) {
      return ErrorHandler.format(e);
    }
  }
};
