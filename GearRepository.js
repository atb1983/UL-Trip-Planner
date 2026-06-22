/**
 * GearRepository: Handles all Spreadsheet Data Access and CSV Imports
 */
class GearRepository {
  constructor(dataSource = CONFIG.DATA_SOURCE, apiConfig = CONFIG.API_CONFIG) {
    this.dataSource = dataSource;
    this.apiConfig = apiConfig;
    this.spreadsheet = SpreadsheetApp.getActiveSpreadsheet(); // Keep reference for SHEET mode
  }

  getClothingValues() { return this._getValues(CONFIG.SHEETS.CLOTHING); } // Uses new CONFIG.SHEETS
  getSleepValues() { return this._getValues(CONFIG.SHEETS.SLEEP); }     // Uses new CONFIG.SHEETS
  
  getMasterGearValues() { 
    const sheetName = CONFIG.SHEETS.MASTER_GEAR; // Uses new CONFIG.SHEETS
    return this._getValues(sheetName); 
  }

  _getValues(sheetName) {
    const cache = CacheService.getScriptCache();
    const syncTs = PropertiesService.getScriptProperties().getProperty("LAST_SYNC_TIMESTAMP") || "0"; // Still relevant for cache invalidation
    const cacheKey = `${this.dataSource}_GEAR_DATA_${sheetName.replace(/\s+/g, '_')}_${syncTs}`;

    let cachedData = cache.get(cacheKey);
    if (cachedData) {
      console.log(`> [GEAR_REPO] Cache Hit for ${sheetName}`);
      return JSON.parse(cachedData);
    }

    console.log(`> [GEAR_REPO] Cache Miss for ${sheetName}. Fetching from ${this.dataSource}...`);

    if (this.dataSource === 'SHEETS') {
      try {
        const sheet = this.spreadsheet.getSheetByName(sheetName);
        if (!sheet) throw new Error(`Sheet "${sheetName}" not found.`);
        const values = sheet.getDataRange().getValues();
        cache.put(cacheKey, JSON.stringify(values), 3600); // Cache for 1 hour
        return values;
      } catch (e) {
        console.error(`> [GEAR_REPO] Fetch from Sheet Failed: ${e.message}`);
        throw new Error(`Failed to read from Google Sheet "${sheetName}". Please ensure it exists and is accessible.`);
      }
    } else if (this.dataSource === 'MONGODB') {
      try {
        const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/gear?category=${encodeURIComponent(sheetName)}`, {
          method: "get",
          headers: { "Authorization": `Bearer ${this.apiConfig.AUTH_TOKEN}` },
          muteHttpExceptions: true
        });

        if (response.getResponseCode() !== 200) throw new Error(`API Error: ${response.getContentText()}`);
        
        const values = JSON.parse(response.getContentText());
        cache.put(cacheKey, JSON.stringify(values), 3600);
        return values;
      } catch (e) {
        console.error(`> [GEAR_REPO] Fetch from API Failed: ${e.message}`);
        throw new Error(`The Gear API is currently offline or unreachable. Please check connection.`);
      }
    } else {
      throw new Error(`Unsupported data source: ${this.dataSource}`);
    }
  }

  fetchClothingGear(searchAct, searchTmp, loadoutMode = SLEEP_MODE_COMFORT, overrideKey, clientOverrides = {}) {
    // 1. Check Client Overrides First (Passed from localStorage)
    const override = clientOverrides[overrideKey];
    if (override) {
      console.log(`> [GEAR_REPO] Applying Client Logic Override for ${overrideKey}`);
      return {
        clothing: override,
        dogActive: override.dogActive || "-", // Allow dogActive to be part of clothing override if needed
        isOverride: true
      };
    }

    const data = this.getClothingValues();
    if (data.length === 0) return { clothing: {}, dogActive: "-" };
    const headers = data[0].map(h => h.toString().toLowerCase().trim());
    const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));
    
    const idx = {
      act: findIdx(["activity"]), temp: findIdx(["temp", "min expected"]),
      loadout: findIdx(["loadout", "mode", "system"]),
      active: findIdx(["active"]), static: findIdx(["static", "carry"]),
      shell: findIdx(["shell"]), bottom: findIdx(["bottom"]),
      shoes: findIdx(["shoes"]), gloves: findIdx(["gloves"]),
      socks: findIdx(["socks"]),
      acc: findIdx(["accessories"]), dog: findIdx(["dog"])
    };

    const row = data.slice(1).find(r => {
      const matchAct = (r[idx.act] || "").toString().toLowerCase().includes(searchAct);
      const matchTemp = (r[idx.temp] || "").toString().replace(/\s+/g, '').toLowerCase() === searchTmp;
      
      // If a loadout column exists, filter by mode. Otherwise, default to matching act/temp.
      const matchLoadout = idx.loadout === -1 || 
        (r[idx.loadout] || "comfort").toString().toLowerCase().includes(loadoutMode.toLowerCase());
        
      return matchAct && matchTemp && matchLoadout;
    });

    if (!row) return { clothing: {}, dogActive: "-" };
    return {
      clothing: {
        active: row[idx.active] || "-", static: row[idx.static] || "-",
        shell: row[idx.shell] || "-", bottom: row[idx.bottom] || "-",
        shoes: row[idx.shoes] || "-", gloves: row[idx.gloves] || "-",
        accessories: row[idx.acc] || "-",
        socks: row[idx.socks] || "-",
        isOverride: false
      },
      dogActive: row[idx.dog] || "-"
    };
  }

  fetchSleepGear(mode, searchTmp, overrideKey, clientOverrides = {}) {
    const override = clientOverrides[overrideKey];
    if (override) {
      console.log(`> [GEAR_REPO] Applying Client Sleep Override: ${overrideKey}`);
      return {
        sleep: override,
        dogSleep: override.dogSleep || "-",
        isOverride: true
      };
    }

    const data = this.getSleepValues(); // Uses new CONFIG.SHEETS
    let tableStart = 1;
    if (mode === SLEEP_MODE_ULTRALIGHT) {
      const hIndices = data.reduce((acc, row, i) => row[0].toString().includes("Min Temp") ? [...acc, i] : acc, []);
      if (hIndices.length >= 2) tableStart = hIndices[1] + 1;
    }
    const row = data.slice(tableStart).find(r => (r[0] || "").toString().toLowerCase().trim() === searchTmp);
    if (!row) return { sleep: {}, dogSleep: "-" };
    return {
      sleep: { pad: row[1] || "-", tent: row[2] || "-", bag: row[3] || "-", base: (row[4] || "-") + " + " + (row[5] || "-"), acc: row[6] || "-" },
      dogSleep: row[7] || "-",
      isOverride: false
    };
  }

  /**
   * Returns a list of all gear names from the repository.
   */
  getSyncedGearNames() {
    try {
      let names = [];
      if (this.dataSource === 'SHEETS') {
        const extractNames = (sheetName) => {
          const values = this._getValues(sheetName);
          values.slice(1).forEach(row => { if (row[0]) names.push(row[0].toString().trim()); });
        };
        extractNames(CONFIG.SHEETS.CLOTHING);
        extractNames(CONFIG.SHEETS.SLEEP);
      } else {
        const clothingData = this.getClothingValues();
        const sleepData = this.getSleepValues();
        [clothingData, sleepData].forEach(data => data.slice(1).forEach(row => { if (row[0]) names.push(row[0].toString().trim()); }));
      }
      return [...new Set(names)];
    } catch (e) {
      console.error("Failed to fetch synced gear names: " + e.message);
      return [];
    }
  }
}

/**
 * Legacy Sync Wrapper
 */
function importPackWizardCSV(csvInput) {
  try {
    const data = Utilities.parseCsv(csvInput);

    if (CONFIG.DATA_SOURCE === 'MONGODB') {
      const headers = data[0].map(h => h.toLowerCase().trim());
      const idxName = headers.indexOf("item") !== -1 ? headers.indexOf("item") : headers.indexOf("name");
      const idxWeight = headers.indexOf("weight");
      const idxBrand = headers.indexOf("brand");
      const idxCategory = headers.indexOf("category");
      const idxPrice = headers.indexOf("price");
      const idxDescription = headers.indexOf("description") !== -1 ? headers.indexOf("description") : headers.indexOf("desc");

      const items = data.slice(1).map(row => ({
        name: row[idxName] || "Unnamed Item",
        category: idxCategory !== -1 ? row[idxCategory] : "Imported",
        weight: parseFloat(row[idxWeight]) || 0,
        brand: idxBrand !== -1 ? row[idxBrand] : "-",
        price: idxPrice !== -1 ? row[idxPrice] : "",
        description: idxDescription !== -1 ? row[idxDescription] : ""
      }));

      const response = UrlFetchApp.fetch(`${CONFIG.API_CONFIG.BASE_URL}/gear/import-csv`, {
        method: "post",
        contentType: "application/json",
        headers: { "Authorization": `Bearer ${CONFIG.API_CONFIG.AUTH_TOKEN}` },
        payload: JSON.stringify({ items: items }),
        muteHttpExceptions: true
      });
      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }
      setSyncTimestamp();
      return { status: `Imported ${items.length} items to MongoDB.` };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet(); // Always uses SpreadsheetApp for import
    let sheet = ss.getSheetByName("Master Gear") || ss.insertSheet("Master Gear");
    sheet.clear();
    
    const headers = data[0].map(h => h.toLowerCase().trim());
    const idxName = headers.indexOf("item") !== -1 ? headers.indexOf("item") : headers.indexOf("name");
    const idxWeight = headers.indexOf("weight");

    const rows = data.slice(1).map(row => [
      row[idxName] || "Unnamed Item",
      "Imported",
      (parseFloat(row[idxWeight]) || 0).toFixed(3)
    ]);

    sheet.getRange(1, 1, 1, 3).setValues([["Name", "Category", "Weight (kg)"]]).setFontWeight("bold");
    sheet.getRange(2, 1, rows.length, 3).setValues(rows);
    setSyncTimestamp();
    return { status: `Imported ${rows.length} items.` };
  } catch (e) {
    return ErrorHandler.format(e);
  }
}

/**
 * Imports the full PackWizard gear library into a "Master Gear" sheet.
 */
function importFullPackWizardLibrary(jsonInput) {
  try {
    const pack = JSON.parse(jsonInput);
    const items = pack.items || [];

    if (CONFIG.DATA_SOURCE === 'MONGODB') {
      const response = UrlFetchApp.fetch(`${CONFIG.API_CONFIG.BASE_URL}/gear/import-json`, {
        method: "post",
        contentType: "application/json",
        headers: { "Authorization": `Bearer ${CONFIG.API_CONFIG.AUTH_TOKEN}` },
        payload: JSON.stringify({ items: items }),
        muteHttpExceptions: true
      });
      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }
      setSyncTimestamp();
      return { status: `Successfully loaded ${items.length} items to MongoDB.` };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet(); // Always uses SpreadsheetApp for import
    let sheet = ss.getSheetByName("Master Gear") || ss.insertSheet("Master Gear");
    sheet.clear();
    
    const syncDate = new Date().toLocaleString();
    const headers = [["Name", "Category", "Weight (kg)", "Brand", "Model", "Last Synced: " + syncDate]];
    sheet.getRange(1, 1, 1, headers[0].length).setValues(headers).setFontWeight("bold").setBackground("#d9ead3");
    
    const rows = items.map(item => [
      item.name || "Unnamed Item",
      item.category || "Uncategorized",
      parseFloat(item.weight) || 0,
      item.brand || "-",
      item.model || "-"
    ]);

    if (rows.length > 0) sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    setSyncTimestamp();
    return { status: `Successfully loaded ${rows.length} items.` };
  } catch (e) { return ErrorHandler.format(e); }
}