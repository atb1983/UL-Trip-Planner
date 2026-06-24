/**
 * App Initialization
 * Checks for required data and shows import dialog if needed
 */

(function() {
  'use strict';

  const AppInit = {
    initialized: false,

    /**
     * Initialize the application
     */
    async init() {
      if (this.initialized) return;
      
      console.log('🚀 Initializing UL Trip Planner...');
      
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

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      AppInit.init();
    });
  } else {
    // DOM already loaded
    AppInit.init();
  }

  // Make available globally
  window.AppInit = AppInit;

})();