/**
 * App Initialization
 * Checks for required data and shows import dialog if needed
 *
 * ── Phase 1C: ESM migration ─────────────────────────────────────────
 * This is the third .js → .mjs migration. Previously it was
 * `js/app.init.js` (classic-script, loaded via `<script src>` in
 * Trip_MainView.html). The file has no Node-side consumers and no
 * test file (it's a browser-only side-effect module), so the migration
 * is minimal: convert to ESM, add `export const AppInit`, and load
 * the file as `<script type="module" src="js/app.init.mjs">`.
 *
 * The file still publishes `window.AppInit` for the existing call
 * sites (none today, but the global is the established pattern) and
 * runs the auto-init on DOMContentLoaded.
 *
 * Load-order fix (Phase 1C): when this file was a classic script
 * (synchronous, runs during HTML parse), `document.readyState` was
 * `'loading'` and the DOMContentLoaded listener waited for the DOM
 * to finish parsing — by which time `api.service.js` (also a classic
 * script, loaded LATER in the document at line 8060 of the built
 * public/index.html) had set `window.API`. As a deferred module,
 * `document.readyState` is `'interactive'` when this file runs, and
 * the old code would have called `init()` immediately in the `else`
 * branch — BEFORE `api.service.mjs` (a sibling deferred module loaded
 * later in document order) had set `window.API`. The fix: extend the
 * DOMContentLoaded wait to also cover the `'interactive'` state. The
 * DOMContentLoaded event fires after ALL deferred modules have run,
 * so the wait guarantees `window.API` is available when `init()`
 * executes. The `'complete'` branch (page fully loaded, e.g. dynamic
 * `import()` from a test or hot-reload) still calls `init()`
 * immediately because DOMContentLoaded has already fired.
 *
 * No test file was added because the file has no testable behavior
 * beyond the DOMContentLoaded timing — the test would need a full
 * browser harness (jsdom + module loader) to exercise the load-order
 * contract, which is out of scope for the in-house SimpleTester.
 */

export const AppInit = {
  initialized: false,

  /**
   * Initialize the application
   */
  async init() {
    if (this.initialized) return;

    console.log('🚀 Initializing Trip Dialed...');

    try {
      // Check if gear data exists
      await this.checkGearData();

      this.initialized = true;
      console.log('✅ App initialization complete');
    } catch (error) {
      console.error('❌ App initialization failed:', error);
    }
  },

  /**
   * Checks if gear data is available
   */
  async checkGearData() {
    try {
      // Try to check import status
      if (typeof window.API !== 'undefined' && window.API.ImportAPI) {
        const status = await window.API.ImportAPI.checkStatus();

        if (!status.hasData) {
          console.warn('⚠️  Gear data not found, showing import dialog');
          this.showImportDialog();
        } else {
          console.log(`✅ Gear data found (last updated: ${status.lastUpdated})`);
        }
      } else {
        console.warn('⚠️  ImportAPI not available, skipping gear data check');
      }
    } catch (error) {
      console.warn('⚠️  Could not check gear data status:', error.message);
      // Don't block app startup if check fails
    }
  },

  /**
   * Shows the import dialog
   */
  showImportDialog() {
    if (typeof window.ImportDialog !== 'undefined') {
      window.ImportDialog.show({
        onComplete: () => {
          console.log('✅ Import dialog closed');
          // Reload or refresh data after import
          setTimeout(() => {
            window.location.reload();
          }, 500);
        }
      });
    } else {
      console.error('❌ ImportDialog not found');
    }
  },

  /**
   * Quick import - automatically loads demo data
   */
  async quickImportDemo() {
    try {
      if (typeof window.API !== 'undefined' && window.API.ImportAPI) {
        console.log('📦 Loading demo data...');
        const result = await window.API.ImportAPI.loadDemo();
        console.log('✅ Demo data loaded:', result);
        return result;
      }
    } catch (error) {
      console.error('❌ Quick import failed:', error);
      throw error;
    }
  }
};

// Initialize when DOM is ready. Phase 1C: we now wait for
// DOMContentLoaded in BOTH the 'loading' and 'interactive' states
// (the old code only waited for 'loading'). As a deferred module,
// this file runs at 'interactive', and DOMContentLoaded fires AFTER
// all deferred modules — so the wait guarantees api.service.mjs has
// set window.API by the time init() runs. The 'complete' branch
// (page fully loaded, e.g. dynamic import) still calls init()
// immediately because DOMContentLoaded has already fired.
if (document.readyState === 'loading' || document.readyState === 'interactive') {
  document.addEventListener('DOMContentLoaded', () => {
    AppInit.init();
  });
} else {
  // DOM already loaded
  AppInit.init();
}

// Make available globally for browser use. The dual-mode pattern
// (named export for ESM consumers + window.AppInit for any classic
// consumers) matches the other Phase 1C migrations. No classic
// consumers exist today, but the global keeps the migration
// reversible and matches the established pattern.
if (typeof window !== 'undefined') {
  window.AppInit = AppInit;
}
