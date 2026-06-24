/**
 * GearDataImporter.js
 * Handles the importing of essential CSV files with proper logging and error handling.
 */

/**
 * Imports gear data from CSV files.
 * @param {string} filePath - The path to the CSV file.
 * @param {string} dataType - The type of data being imported (e.g., 'Clothing & Activities', 'Sleep System').
 * @returns {Promise<Object>} - A promise that resolves with the imported data.
 */
async function importGearDataFromCSV(filePath, dataType) {
  console.log(`> [IMPORTER] Starting import for ${dataType} from ${filePath}`);
  
  try {
    // Simulate fetching data from a CSV file
    // In a real implementation, you would use a library like Papa Parse or similar
    const response = await fetch(filePath);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${filePath}: ${response.statusText}`);
    }
    
    const csvData = await response.text();
    console.log(`> [IMPORTER] Successfully fetched ${dataType} data.`);
    
    // Parse the CSV data
    const parsedData = parseCSV(csvData);
    console.log(`> [IMPORTER] Successfully parsed ${dataType} data. Found ${parsedData.length} records.`);
    
    return parsedData;
  } catch (error) {
    console.error(`> [IMPORTER] Error importing ${dataType} data:`, error);
    throw error;
  }
}

/**
 * Parses CSV data into an array of objects.
 * @param {string} csvData - The CSV data to parse.
 * @returns {Array<Object>} - An array of objects representing the CSV data.
 */
function parseCSV(csvData) {
  const lines = csvData.split('\n');
  const headers = lines[0].split(',');
  const result = [];
  
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    
    const values = line.split(',');
    const entry = {};
    
    for (let j = 0; j < headers.length; j++) {
      entry[headers[j]] = values[j];
    }
    
    result.push(entry);
  }
  
  return result;
}

/**
 * Loads gear data from IndexedDB if available, otherwise imports from CSV.
 * @param {string} dataType - The type of data being loaded.
 * @param {string} csvFilePath - The path to the CSV file.
 * @returns {Promise<Object>} - A promise that resolves with the loaded data.
 */
async function loadGearData(dataType, csvFilePath) {
  console.log(`> [IMPORTER] Attempting to load ${dataType} data.`);
  
  try {
    // Check if data is available in IndexedDB
    const cachedData = await getCachedData(dataType);
    if (cachedData) {
      console.log(`> [IMPORTER] Loaded ${dataType} data from IndexedDB.`);
      return cachedData;
    }
    
    // If not, import from CSV
    console.log(`> [IMPORTER] ${dataType} data not found in IndexedDB. Importing from CSV.`);
    const importedData = await importGearDataFromCSV(csvFilePath, dataType);
    
    // Cache the imported data in IndexedDB
    await cacheData(dataType, importedData);
    console.log(`> [IMPORTER] Cached ${dataType} data in IndexedDB.`);
    
    return importedData;
  } catch (error) {
    console.error(`> [IMPORTER] Error loading ${dataType} data:`, error);
    throw error;
  }
}

/**
 * Retrieves cached data from IndexedDB.
 * @param {string} dataType - The type of data being retrieved.
 * @returns {Promise<Object|null>} - A promise that resolves with the cached data or null if not found.
 */
async function getCachedData(dataType) {
  try {
    // Simulate retrieving data from IndexedDB
    // In a real implementation, you would use the IndexedDB API
    const db = await openIndexedDB();
    const data = await db.get(dataType);
    return data || null;
  } catch (error) {
    console.error(`> [IMPORTER] Error retrieving cached ${dataType} data:`, error);
    return null;
  }
}

/**
 * Caches data in IndexedDB.
 * @param {string} dataType - The type of data being cached.
 * @param {Object} data - The data to cache.
 * @returns {Promise<void>} - A promise that resolves when the data is cached.
 */
async function cacheData(dataType, data) {
  try {
    // Simulate caching data in IndexedDB
    // In a real implementation, you would use the IndexedDB API
    const db = await openIndexedDB();
    await db.put(dataType, data);
  } catch (error) {
    console.error(`> [IMPORTER] Error caching ${dataType} data:`, error);
    throw error;
  }
}

/**
 * Opens a connection to IndexedDB.
 * @returns {Promise<Object>} - A promise that resolves with the database connection.
 */
async function openIndexedDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('GearDataDB', 1);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('gearData')) {
        db.createObjectStore('gearData');
      }
    };
    
    request.onsuccess = (event) => {
      resolve(event.target.result);
    };
    
    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
}

// Export the functions for use in other files
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    importGearDataFromCSV,
    loadGearData,
    getCachedData,
    cacheData,
    openIndexedDB,
  };
}

// Export the functions for use in the browser
if (typeof window !== 'undefined') {
  window.GearDataImporter = {
    importGearDataFromCSV,
    loadGearData,
    getCachedData,
    cacheData,
    openIndexedDB,
  };
}