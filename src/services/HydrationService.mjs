/**
 * HydrationService.mjs — Application state hydration & trip restoration.
 * =========================================================================
 * Extracted from DashboardController.html to provide a standalone, single-responsibility
 * service for restoring cached trip state, manual mission windows, and local storage state.
 */

var HydrationService = {
  /**
   * Reads and parses local trip cache (lastApiResult).
   * @returns {Object|null}
   */
  getCachedLocalResult: function () {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      var raw = window.localStorage.getItem('lastApiResult');
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.timestamp && parsed.activity) {
        return parsed;
      }
    } catch (_) {}
    return null;
  },

  /**
   * Hydrates state from local storage or server response state.
   * @param {Object} [state] — Optional server response envelope { result: Object }
   * @returns {Object|null} Hydrated trip data or null.
   */
  hydrateCachedTrip: function (state) {
    var localResult = this.getCachedLocalResult();
    var validServerResult = (state && state.result && state.result.timestamp && state.result.activity)
      ? state.result
      : null;

    var hydrated = localResult || validServerResult;

    if (hydrated && hydrated.missionWindow && hydrated.missionWindow.isCustom) {
      this.restoreManualWindow(hydrated.missionWindow);
    }

    // ONE owner for the current result (src/stores/lastApiResult.mjs). This
    // used to be a fourth `window.lastApiResult =` site, which is why the
    // record had no stated owner.
    if (typeof window !== 'undefined' && hydrated) {
      (globalThis.ApiResults || window.ApiResults).set(hydrated);
    }

    return hydrated;
  },

  /**
   * Restores manual window parameters onto window scope for slider/ui controls.
   * @param {Object} missionWindow
   */
  restoreManualWindow: function (missionWindow) {
    if (!missionWindow || typeof window === 'undefined') return;
    window.customStartTs = missionWindow.start;
    window.customDurationHours = missionWindow.durationHours;
    var nowTs = Math.floor(Date.now() / 1000);
    window.customStartOffset = Math.max(0, Math.floor((window.customStartTs - nowTs) / 3600));
  }
};

export { HydrationService };


