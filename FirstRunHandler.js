/**
 * FirstRunHandler.js
 * Handles the logic for detecting a first run and prompting the user to import sample data.
 */

/**
 * Checks if this is the first run by verifying the presence of data in IndexedDB or localStorage.
 * @returns {Promise<boolean>} - A promise that resolves with true if it's the first run, false otherwise.
 */
async function isFirstRun() {
  try {
    // Check localStorage for any saved data
    const hasLocalData = localStorage.length > 0;
    if (hasLocalData) {
      console.log("> [FIRST_RUN] Found data in localStorage. Not a first run.");
      return false;
    }

    // Check IndexedDB for any saved data
    const hasIndexedDBData = await checkIndexedDB();
    if (hasIndexedDBData) {
      console.log("> [FIRST_RUN] Found data in IndexedDB. Not a first run.");
      return false;
    }

    console.log("> [FIRST_RUN] No data found. This is a first run.");
    return true;
  } catch (error) {
    console.error("> [FIRST_RUN] Error checking for first run:", error);
    return true; // Assume first run if there's an error
  }
}

/**
 * Checks if there is any data in IndexedDB.
 * @returns {Promise<boolean>} - A promise that resolves with true if data exists, false otherwise.
 */
async function checkIndexedDB() {
  return new Promise((resolve) => {
    const request = indexedDB.open('UL_TripPlanner_DB', 1);
    
    request.onsuccess = (event) => {
      const db = event.target.result;
      const transaction = db.transaction(db.objectStoreNames, 'readonly');
      let hasData = false;
      
      // Check each object store for data
      for (const storeName of db.objectStoreNames) {
        const storeRequest = transaction.objectStore(storeName).count();
        storeRequest.onsuccess = () => {
          if (storeRequest.result > 0) {
            hasData = true;
          }
        };
      }
      
      transaction.oncomplete = () => {
        db.close();
        resolve(hasData);
      };
    };
    
    request.onerror = () => {
      resolve(false); // Assume no data if there's an error
    };
  });
}

/**
 * Shows a dialog prompting the user to import sample data.
 */
function showImportSampleDataDialog() {
  console.log("> [FIRST_RUN] Showing import sample data dialog.");
  
  const overlay = document.createElement('div');
  overlay.id = 'first-run-overlay';
  overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.7); z-index: 10000; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(8px); animation: fadeIn 0.3s ease;';
  
  const dialog = document.createElement('div');
  dialog.id = 'first-run-dialog';
  dialog.style.cssText = 'background: var(--color-card-bg, #1a1a1a); color: var(--color-text, #fff); padding: 30px; border-radius: 16px; box-shadow: 0 10px 40px rgba(0,0,0,0.5); z-index: 1001; max-width: 450px; width: 90%; text-align: center; border: 1px solid var(--color-border, #333);';
  
  dialog.innerHTML = `
    <div style="font-size: 48px; margin-bottom: 15px;">🚀</div>
    <h2 style="margin-top: 0; color: var(--color-accent, #3498db); font-weight: 900; font-size: 22px;">Welcome to the Trip Planner!</h2>
    <p style="color: var(--color-text-secondary, #aaa); line-height: 1.6; font-size: 14px;">To get you started, would you like to import the recommended sample gear library? This will populate your clothing and sleep systems.</p>
    <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 25px;">
      <button id="import-sample-data-btn" style="padding: 14px; background: var(--color-accent, #3498db); color: white; border: none; border-radius: 10px; cursor: pointer; font-weight: 700; font-size: 14px; transition: all 0.2s;">
        ✅ Yes, Import Sample Data (Recommended)
      </button>
      <button id="skip-import-btn" style="padding: 12px; background: transparent; color: var(--color-text-secondary, #888); border: none; cursor: pointer; font-size: 12px; font-weight: 600;">
        No, I'll start from scratch
      </button>
    </div>
  `;
  
  overlay.appendChild(dialog);
  // Add the dialog to the body
  document.body.appendChild(overlay);
  
  // Handle button clicks
  document.getElementById('skip-import-btn').addEventListener('click', () => {
    console.log("> [FIRST_RUN] User skipped importing sample data.");
    overlay.remove();
    localStorage.setItem('has_seen_welcome_message', 'true');
  });
  
  document.getElementById('import-sample-data-btn').addEventListener('click', async () => {
    console.log("> [FIRST_RUN] User chose to import sample data.");
    const btn = document.getElementById('import-sample-data-btn');
    btn.disabled = true;
    btn.textContent = 'Importing...';
    
    try {
      // Import sample data
      await importSampleData();
      console.log("> [FIRST_RUN] Sample data imported successfully.");
      
      // Show a success message
      showSuccessMessage('Sample data imported successfully!');
      overlay.remove();
      localStorage.setItem('has_seen_welcome_message', 'true');
    } catch (error) {
      console.error("> [FIRST_RUN] Failed to import sample data:", error);
      btn.textContent = 'Import Failed. Please try again.';
    }
  });
}

/**
 * Imports sample data from CSV files.
 */
async function importSampleData() {
  try {
    // Import clothing and sleep system data
    const clothingData = await GearDataImporter.importGearDataFromCSV(
      'UL Hiking System - Clothing & Activities.csv',
      'Clothing & Activities'
    );
    const sleepData = await GearDataImporter.importGearDataFromCSV(
      'UL Hiking System - Sleep System.csv',
      'Sleep System'
    );
    
    // Cache the data in IndexedDB
    await GearDataImporter.cacheData('Clothing & Activities', clothingData);
    await GearDataImporter.cacheData('Sleep System', sleepData);
    
    // Set a flag in localStorage to indicate that sample data has been imported
    localStorage.setItem('sampleDataImported', 'true');
  } catch (error) {
    console.error("> [FIRST_RUN] Error importing sample data:", error);
    throw error;
  }
}

/**
 * Shows a success message.
 * @param {string} message - The message to display.
 */
function showSuccessMessage(message) {
  const toast = document.createElement('div');
  toast.style.position = 'fixed';
  toast.style.bottom = '20px';
  toast.style.right = '20px';
  toast.style.padding = '12px 20px';
  toast.style.backgroundColor = '#4CAF50';
  toast.style.color = 'white';
  toast.style.borderRadius = '4px';
  toast.style.boxShadow = '0 2px 10px rgba(0, 0, 0, 0.1)';
  toast.style.zIndex = '1000';
  toast.textContent = message;
  
  document.body.appendChild(toast);
  
  setTimeout(() => {
    toast.remove();
  }, 3000);
}

/**
 * Shows an error message.
 * @param {string} message - The message to display.
 */
function showErrorMessage(message) {
  const toast = document.createElement('div');
  toast.style.position = 'fixed';
  toast.style.bottom = '20px';
  toast.style.right = '20px';
  toast.style.padding = '12px 20px';
  toast.style.backgroundColor = '#F44336';
  toast.style.color = 'white';
  toast.style.borderRadius = '4px';
  toast.style.boxShadow = '0 2px 10px rgba(0, 0, 0, 0.1)';
  toast.style.zIndex = '1000';
  toast.textContent = message;
  
  document.body.appendChild(toast);
  
  setTimeout(() => {
    toast.remove();
  }, 3000);
}

// Export the functions for use in other files
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    isFirstRun,
    showImportSampleDataDialog,
    importSampleData,
  };
}

// Export the functions for use in the browser
if (typeof window !== 'undefined') {
  window.FirstRunHandler = {
    isFirstRun,
    showImportSampleDataDialog,
    importSampleData,
  };
}

// Initialize the first run handler when the DOM is loaded
if (typeof window !== 'undefined') {
  document.addEventListener('DOMContentLoaded', async () => {
    const firstRun = await FirstRunHandler.isFirstRun();
    if (firstRun) {
      FirstRunHandler.showImportSampleDataDialog();
    }
  });
}