/**
 * SavedLocationsPresenter: Manages the UI configuration and data preparation for the Favourite Locations Dialog.
 */
const SavedLocationsPresenter = {
  /**
   * Generates the configuration for the Favourite Locations modal.
   * Following the established project pattern for dialog presenters.
   * 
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