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
  
  // Create the dialog element
  const dialog = document.createElement('div');
  dialog.id = 'first-run-dialog';
  dialog.style.position = 'fixed';
  dialog.style.top = '50%';
  dialog.style.left = '50%';
  dialog.style.transform = 'translate(-50%, -50%)';
  dialog.style.backgroundColor = 'white';
  dialog.style.padding = '20px';
  dialog.style.borderRadius = '8px';
  dialog.style.boxShadow = '0 2px 10px rgba(0, 0, 0, 0.1)';
  dialog.style.zIndex = '1000';
  dialog.style.maxWidth = '500px';
  dialog.style.width = '90%';
  
  dialog.innerHTML = `
    <h2 style="margin-top: 0; color: #333;">Welcome to UL Trip Planner!</h2>
    <p style="color: #666;">It looks like this is your first time using the app. Would you like to import sample data to get started?</p>
    <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px;">
      <button id="skip-import-btn" style="padding: 8px 16px; background: #ccc; border: none; border-radius: 4px; cursor: pointer;">Skip</button>
      <button id="import-sample-data-btn" style="padding: 8px 16px; background: #4CAF50; color: white; border: none; border-radius: 4px; cursor: pointer;">Import Sample Data</button>
    </div>
  `;
  
  // Add the dialog to the body
  document.body.appendChild(dialog);
  
  // Handle button clicks
  document.getElementById('skip-import-btn').addEventListener('click', () => {
    console.log("> [FIRST_RUN] User skipped importing sample data.");
    dialog.remove();
  });
  
  document.getElementById('import-sample-data-btn').addEventListener('click', async () => {
    console.log("> [FIRST_RUN] User chose to import sample data.");
    dialog.remove();
    
    try {
      // Import sample data
      await importSampleData();
      console.log("> [FIRST_RUN] Sample data imported successfully.");
      
      // Show a success message
      showSuccessMessage('Sample data imported successfully!');
    } catch (error) {
      console.error("> [FIRST_RUN] Failed to import sample data:", error);
      showErrorMessage('Failed to import sample data. Please try again.');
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