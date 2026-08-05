/**
 * ApiKeyManager — minimal backward-compat shim.
 *
 * The full standalone API-key modal that used to live here is gone — API
 * key entry has been folded into the Preferences hub's "API Keys" section
 * (src/components/PreferencesPanel.html, renderApiKeyCard).
 *
 * This file remains so the dozens of inline
 *   onclick="...window.ApiKeyManager.showModal()..."
 * handlers across the codebase keep working without rewriting each one.
 *
 * showModal() closes any open modal, opens Preferences at the "API Keys"
 * section, and returns a Promise that resolves `true` once the user
 * actually saves a key (so legacy callers can auto-retry their pending
 * request) and `false` if they cancel/timeout (so the caller doesn't loop).
 */
export const ApiKeyManager = {
  showModal: function () {
    // Snapshot only the masked status state. Raw credentials are never
    // read from a browser global by this compatibility shim.
    const hasOpenWeatherKey = () => {
      try {
        return !!(window.__apiKeyStatus && window.__apiKeyStatus.openweather
          && window.__apiKeyStatus.openweather.configured);
      } catch (_) { return false; }
    };
    const hadKeyOnEntry = hasOpenWeatherKey();

    if (typeof window.globalCloseTopmostModal === 'function') {
      window.globalCloseTopmostModal();
    }
    setTimeout(() => {
      if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
      }
    }, 60);

    return new Promise((resolve) => {
      const startedAt = Date.now();
      const ms = setInterval(() => {
        const nowHasKey = hasOpenWeatherKey();
        if (nowHasKey && !hadKeyOnEntry) {
          clearInterval(ms);
          resolve(true);
          return;
        }
        // Five-minute ceiling so we don't leak an interval if the user
        // abandons the dialog without entering a key. The polling lives
        // behind a settime(60) close → 800ms poll, so the cost is small.
        if (Date.now() - startedAt > 5 * 60 * 1000) {
          clearInterval(ms);
          resolve(false);
        }
      }, 800);
    });
  }
};
if (typeof window !== 'undefined') {
  window.ApiKeyManager = ApiKeyManager;
}
