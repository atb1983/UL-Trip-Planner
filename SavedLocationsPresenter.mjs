/**
 * SavedLocationsPresenter.mjs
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
 */
export const SavedLocationsPresenter = {
  /**
   * Generates the configuration for the Favourite Locations modal.
   * @param {boolean} isSelectionDisabled - Whether the 'Select' functionality should be suppressed.
   * @returns {Object} Configuration object containing the HTML content and metadata.
   */
  getDialogConfig(isSelectionDisabled = false) {
    try {
      const template = HtmlService.createTemplateFromFile('Dialog_SavedLocation');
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
