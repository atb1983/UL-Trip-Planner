/**
 * GearRepository: Handles all Spreadsheet Data Access and CSV Imports
 */
class GearRepository {
  constructor(spreadsheet = SpreadsheetApp.getActiveSpreadsheet()) {
    this.ss = spreadsheet;
  }

  getClothingValues() { return this._getValues(CONFIG.SHEETS.CLOTHING); }
  getSleepValues() { return this._getValues(CONFIG.SHEETS.SLEEP); }
  
  getMasterGearValues() { 
    // Fallback if CONFIG.SHEETS.MASTER_GEAR is not defined in Config.gs
    const sheetName = (CONFIG.SHEETS && CONFIG.SHEETS.MASTER_GEAR) ? CONFIG.SHEETS.MASTER_GEAR : "Master Gear";
    return this._getValues(sheetName); 
  }

  _getValues(sheetName) {
    const cache = CacheService.getScriptCache();
    // Include the last sync timestamp in the cache key to ensure invalidation after a gear sync.
    const syncTs = PropertiesService.getScriptProperties().getProperty("LAST_SYNC_TIMESTAMP") || "0";
    const cacheKey = `GEAR_DATA_${sheetName}_${syncTs}`;

    let cachedData = cache.get(cacheKey);
    if (cachedData) {
      console.log(`> [GEAR_REPO] Cache Hit for ${sheetName}`);
      return JSON.parse(cachedData);
    }

    console.log(`> [GEAR_REPO] Cache Miss for ${sheetName}. Fetching from spreadsheet...`);
    const sheet = this.ss.getSheetByName(sheetName);
    if (!sheet) throw new Error(`Sheet "${sheetName}" not found.`);
    const values = sheet.getDataRange().getValues();
    cache.put(cacheKey, JSON.stringify(values), 3600); // Cache for 1 hour (3600 seconds)
    return values;
  }

  fetchClothingGear(searchAct, searchTmp, loadoutMode = "comfort") {
    // 1. Check User Overrides First
    const overrideKey = `${searchAct}_${searchTmp}_${loadoutMode}`.toLowerCase().replace(/\s+/g, '');
    const overrides = JSON.parse(PropertiesService.getUserProperties().getProperty('CLOTHING_LOGIC_OVERRIDES') || '{}');
    
    if (overrides[overrideKey]) {
      console.log(`> [GEAR_REPO] Using User Override for ${overrideKey}`);
      return {
        clothing: overrides[overrideKey],
        dogActive: "-" // Dog logic remains standard or can be added to the override object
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
        socks: row[idx.socks] || "-"
      },
      dogActive: row[idx.dog] || "-"
    };
  }

  fetchSleepGear(mode, searchTmp) {
    const data = this.getSleepValues();
    let tableStart = 1;
    if (mode === "ultralight") {
      const hIndices = data.reduce((acc, row, i) => row[0].toString().includes("Min Temp") ? [...acc, i] : acc, []);
      if (hIndices.length >= 2) tableStart = hIndices[1] + 1;
    }
    const row = data.slice(tableStart).find(r => (r[0] || "").toString().toLowerCase().trim() === searchTmp);
    if (!row) return { sleep: {}, dogSleep: "-" };
    return {
      sleep: { pad: row[1] || "-", tent: row[2] || "-", bag: row[3] || "-", base: (row[4] || "-") + " + " + (row[5] || "-"), acc: row[6] || "-" },
      dogSleep: row[7] || "-"
    };
  }
}

/**
 * Legacy Sync Wrapper
 */
function importPackWizardCSV(csvInput) {
  try {
    const data = Utilities.parseCsv(csvInput);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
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
    const ss = SpreadsheetApp.getActiveSpreadsheet();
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