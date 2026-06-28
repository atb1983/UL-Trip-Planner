/**
 * MongoGearRepository: MongoDB Atlas Data API provider.
 */
class MongoGearRepository {
  constructor(apiConfig = CONFIG.API_CONFIG) {
    this.apiConfig = { ...apiConfig };
    try {
      const connUrl = PropertiesService.getScriptProperties().getProperty("MONGODB_CONNECTION_URL");
      if (connUrl) {
        const raw = connUrl.replace(/^mongodb(?:\+srv)?:\/\//, '');
        const slashIdx = raw.indexOf('/');
        if (slashIdx !== -1) {
          const pathPart = raw.substring(slashIdx + 1);
          const qIdx = pathPart.indexOf('?');
          const dbName = qIdx !== -1 ? pathPart.substring(0, qIdx) : pathPart;
          if (dbName.trim()) {
            this.apiConfig.DATABASE_NAME = decodeURIComponent(dbName.trim());
          }
        }

        if (!this.apiConfig.CLUSTER_NAME) {
          const atIdx = raw.indexOf('@');
          const hostPart = atIdx !== -1 ? raw.substring(atIdx + 1) : raw;
          const hostName = hostPart.split('/')[0].split(':')[0];
          const hostParts = hostName.split('.');
          if (hostParts.length > 0 && hostParts[0]) {
            this.apiConfig.CLUSTER_NAME = hostParts[0];
          }
        }
        console.log(`> [MONGO_REPO] Parsed connection URL: DB=${this.apiConfig.DATABASE_NAME}, Cluster=${this.apiConfig.CLUSTER_NAME}`);
      }
    } catch (e) {
      console.warn("> [MONGO_REPO] Connection URL parsing failed, using config: " + e.message);
    }
  }

  readCategory(categoryName) {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "sheets",
        filter: { category: categoryName }
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/findOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return (data.document && data.document.rows) ? data.document.rows : [];
    } catch (e) {
      console.error(`> [MONGO_REPO] Fetch from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to query from MongoDB Atlas Data API. Please check your script property MONGODB_API_KEY and API_CONFIG.`);
    }
  }

  getCategoryTimestamp(categoryName) {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "sheets",
        filter: { category: categoryName },
        projection: { updatedAt: 1 }
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/findOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        return null;
      }

      const data = JSON.parse(response.getContentText());
      return data.document ? data.document.updatedAt : null;
    } catch (e) {
      console.warn(`> [MONGO_REPO] Fetch timestamp failed: ${e.message}`);
      return null;
    }
  }

  writeCategory(categoryName, rows) {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "sheets",
        filter: { category: categoryName },
        update: { $set: { category: categoryName, rows: rows, updatedAt: new Date().toISOString() } },
        upsert: true
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/updateOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }
      return true;
    } catch (e) {
      console.error(`> [MONGO_REPO] Write to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to write to MongoDB Atlas. Details: ${e.message}`);
    }
  }
}

/**
 * GoogleSheetsGearRepository: Native Google Sheets provider.
 */
class GoogleSheetsGearRepository {
  constructor() {
    this.spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  }

  readCategory(categoryName) {
    try {
      const sheet = this.spreadsheet.getSheetByName(categoryName);
      if (!sheet) {
        console.warn(`> [SHEETS_REPO] Sheet not found: ${categoryName}`);
        return [];
      }
      return sheet.getDataRange().getValues();
    } catch (e) {
      console.error(`> [SHEETS_REPO] Read Sheet Failed: ${e.message}`);
      throw new Error(`Failed to read from Google Sheet: ${categoryName}. Details: ${e.message}`);
    }
  }

  writeCategory(categoryName, rows) {
    try {
      let sheet = this.spreadsheet.getSheetByName(categoryName);
      if (!sheet) {
        sheet = this.spreadsheet.insertSheet(categoryName);
      }
      sheet.clear();
      if (rows && rows.length > 0) {
        sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
      }
      return true;
    } catch (e) {
      console.error(`> [SHEETS_REPO] Write Sheet Failed: ${e.message}`);
      throw new Error(`Failed to write to Google Sheet: ${categoryName}. Details: ${e.message}`);
    }
  }
}

/**
 * GearRepository: High-level repository that acts as a boundary.
 * Orchestrates caching and uses the configured repository provider (strategy pattern).
 */
class GearRepository {
  constructor(dataSource = CONFIG.DATA_SOURCE, apiConfig = CONFIG.API_CONFIG) {
    this.dataSource = dataSource;
    if (dataSource === 'MONGODB') {
      this.provider = new MongoGearRepository(apiConfig);
    } else {
      this.provider = new GoogleSheetsGearRepository();
    }
  }

  getClothingValues() { return this._getValues(CONFIG.SHEETS.CLOTHING); }
  getSleepValues() { return this._getValues(CONFIG.SHEETS.SLEEP); }
  getMasterGearValues() { return this._getValues(CONFIG.SHEETS.MASTER_GEAR); }

  _getValues(sheetName) {
    const cache = CacheService.getScriptCache();
    const cacheKey = `${this.dataSource}_GEAR_DATA_${sheetName.replace(/\s+/g, '_')}`;

    let cachedDataStr = cache.get(cacheKey);
    let cachedObj = null;
    if (cachedDataStr) {
      try {
        cachedObj = JSON.parse(cachedDataStr);
      } catch (e) {}
    }

    let dbUpdatedAt = null;
    if (this.dataSource === 'MONGODB' && typeof this.provider.getCategoryTimestamp === 'function') {
      try {
        dbUpdatedAt = this.provider.getCategoryTimestamp(sheetName);
      } catch (e) {
        console.warn(`> [GEAR_REPO] Failed to fetch timestamp for ${sheetName}: ${e.message}`);
      }
    }

    if (cachedObj && (!dbUpdatedAt || cachedObj.updatedAt === dbUpdatedAt)) {
      console.log(`> [GEAR_REPO] Cache Hit for ${sheetName}`);
      return cachedObj.values;
    }

    console.log(`> [GEAR_REPO] Cache Miss or Stale for ${sheetName}. Fetching from provider (${this.dataSource})...`);
    let values = this.provider.readCategory(sheetName);

    // If database has no info for clothing or sleep sheets, trigger automatic CSV fallback import
    if ((!values || values.length <= 1) && (sheetName === CONFIG.SHEETS.CLOTHING || sheetName === CONFIG.SHEETS.SLEEP)) {
      console.log(`> [GEAR_REPO] DB has no info for ${sheetName}. Triggering automatic CSV import fallback...`);
      try {
        if (typeof importFromExcelFallback === 'function') {
          const res = importFromExcelFallback();
          if (res && res.success) {
            values = this.provider.readCategory(sheetName);
            if (this.dataSource === 'MONGODB' && typeof this.provider.getCategoryTimestamp === 'function') {
              dbUpdatedAt = this.provider.getCategoryTimestamp(sheetName);
            }
          }
        }
      } catch (e) {
        console.error("> [GEAR_REPO] Automatic CSV fallback import failed: " + e.message);
      }
    }

    const dataToCache = {
      updatedAt: dbUpdatedAt || new Date().toISOString(),
      values: values
    };
    cache.put(cacheKey, JSON.stringify(dataToCache), 3600);
    return values;
  }

  seedCategory(categoryName, rows) {
    const success = this.provider.writeCategory(categoryName, rows);
    this._invalidateCache();
    return success;
  }

  fetchClothingGear(searchAct, searchTmp, loadoutMode = SLEEP_MODE_COMFORT, overrideKey, clientOverrides = {}) {
    // 1. Check Client Overrides First (Passed from localStorage)
    const override = clientOverrides[overrideKey];
    if (override) {
      console.log(`> [GEAR_REPO] Applying Client Logic Override for ${overrideKey}`);
      return {
        clothing: override,
        dogActive: override.dogActive || "-",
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

    const data = this.getSleepValues();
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

  getSyncedGearNames() {
    try {
      let names = [];
      const clothingData = this.getClothingValues();
      const sleepData = this.getSleepValues();
      [clothingData, sleepData].forEach(data => {
        if (data && data.length > 0) {
          data.slice(1).forEach(row => {
            if (row[0]) names.push(row[0].toString().trim());
          });
        }
      });
      return [...new Set(names)];
    } catch (e) {
      console.error("Failed to fetch synced gear names: " + e.message);
      return [];
    }
  }

  getGearLibraryFull() {
    let masterGear = this.getMasterGearValues();
    if (masterGear.length === 0) {
      // In local dev, if DB is empty, try to read from the source CSV directly to avoid stale PackData.js
      if (typeof DriveApp !== 'undefined' && this.dataSource !== 'MONGODB') {
        try {
          // The comment in PackData.js mentions this filename.
          const files = DriveApp.getFilesByName("atb1983's Pack.csv");
          if (files.hasNext()) {
            console.log("> [GEAR_REPO] Found 'atb1983's Pack.csv', parsing for live fallback gear library...");
            const csvData = files.next().getBlob().getDataAsString();
            const data = Utilities.parseCsv(csvData);
            if (data.length > 1) {
              masterGear = data; // Populate masterGear with CSV data
            }
          }
        } catch (e) {
          console.warn("> [GEAR_REPO] Failed to parse fallback CSV: " + e.message);
        }
      }
    }
    if (masterGear.length === 0) {
      if (this.dataSource !== 'MONGODB' && typeof STATIC_PACK_DATA !== 'undefined' && STATIC_PACK_DATA && STATIC_PACK_DATA.length > 0) {
        return STATIC_PACK_DATA.map(item => {
          const markedAsWeightType = item.markedAsWeightType !== undefined
            ? parseInt(item.markedAsWeightType, 10) || 0
            : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0));
          return {
            brand: item.brand || "",
            category: item.category || "Other",
            description: item.description || item.desc || "",
            imageUrl: item.imageUrl || item.imgUrl || "",
            item: item.item || item.name || "",
            listSubtitle: item.listSubtitle || item.displayName || "",
            listTitle: item.listTitle || "",
            markedAsWeightType: markedAsWeightType,
            price: item.price !== undefined ? item.price.toString() : (item.tempRange !== undefined ? item.tempRange.toString() : ""),
            quantity: item.quantity !== undefined ? item.quantity : 1,
            unit: item.unit || "g",
            url: item.url || "",
            weight: item.weight || 0,
            tags: item.tags ? (Array.isArray(item.tags) ? item.tags : item.tags.toString().split(',').map(t => t.trim()).filter(Boolean)) : [],

            name: item.item || item.name || "",
            displayName: item.listSubtitle || item.displayName || "",
            desc: item.description || item.desc || "",
            imgUrl: item.imageUrl || item.imgUrl || "",
            isWorn: markedAsWeightType === 1,
            isConsumable: markedAsWeightType === 2
          };
        });
      }
      return [];
    }

    const headers = masterGear[0].map(h => h.toString().toLowerCase().trim());
    const findIdx = (keys) => {
      const lowerKeys = keys.map(k => k.toLowerCase());
      return headers.findIndex(h => lowerKeys.includes(h));
    };

    const idxBrand = findIdx(["brand"]);
    const idxCategory = findIdx(["category"]);
    const idxDescription = findIdx(["description", "desc"]);
    const idxImageUrl = findIdx(["imageurl", "imageUrl", "img", "image"]);
    const idxItem = findIdx(["item", "name"]);
    const idxListSubtitle = findIdx(["listsubtitle", "listSubtitle", "displayname", "display"]);
    const idxListTitle = findIdx(["listtitle", "listTitle"]);
    const idxMarkedAsWeightType = findIdx(["markedasweighttype", "markedAsWeightType"]);
    const idxPrice = findIdx(["price"]);
    const idxQuantity = findIdx(["quantity"]);
    const idxUnit = findIdx(["unit"]);
    const idxUrl = findIdx(["url"]);
    const idxWeight = findIdx(["weight"]);
    const idxBestForTemp = findIdx(["bestfortemp", "bestForTemp", "bestfortemperature", "temperature"]);
    const idxBestForActivity = findIdx(["bestforactivity", "bestForActivity", "activity"]);
    const idxTags = findIdx(["tags", "tag"]);

    return masterGear.slice(1).map(row => {
      const weightVal = idxWeight !== -1 ? parseFloat(row[idxWeight]) || 0 : 0;
      const weightTypeVal = idxMarkedAsWeightType !== -1 && row[idxMarkedAsWeightType] !== "" ? parseInt(row[idxMarkedAsWeightType], 10) || 0 : 0;
      const categoryVal = idxCategory !== -1 && row[idxCategory] ? row[idxCategory].toString().trim() : "Other";

      let tagsArray = [];
      if (idxTags !== -1 && row[idxTags]) {
        tagsArray = Array.isArray(row[idxTags]) ? row[idxTags] : row[idxTags].toString().split(',').map(t => t.trim()).filter(Boolean);
      }
      // Per user request: if category is present, add it to tags.
      if (categoryVal !== "Other" && !tagsArray.map(t => t.toLowerCase()).includes(categoryVal.toLowerCase())) {
        tagsArray.push(categoryVal);
      }

      const itemObj = {
        brand: idxBrand !== -1 && row[idxBrand] ? row[idxBrand].toString().trim() : "",
        category: categoryVal,
        description: idxDescription !== -1 && row[idxDescription] ? row[idxDescription].toString().trim() : "",
        imageUrl: idxImageUrl !== -1 && row[idxImageUrl] ? row[idxImageUrl].toString().trim() : "",
        item: idxItem !== -1 && row[idxItem] ? row[idxItem].toString().trim() : "",
        listSubtitle: idxListSubtitle !== -1 && row[idxListSubtitle] ? row[idxListSubtitle].toString().trim() : "",
        listTitle: idxListTitle !== -1 && row[idxListTitle] ? row[idxListTitle].toString().trim() : "",
        markedAsWeightType: weightTypeVal,
        price: idxPrice !== -1 && row[idxPrice] ? row[idxPrice].toString().trim() : "",
        quantity: idxQuantity !== -1 && row[idxQuantity] !== "" ? parseInt(row[idxQuantity], 10) || 1 : 1,
        unit: idxUnit !== -1 && row[idxUnit] ? row[idxUnit].toString().trim() : "g",
        url: idxUrl !== -1 && row[idxUrl] ? row[idxUrl].toString().trim() : "",
        bestForTemp: idxBestForTemp !== -1 && row[idxBestForTemp] ? row[idxBestForTemp].toString().trim() : "any",
        bestForActivity: idxBestForActivity !== -1 && row[idxBestForActivity] ? row[idxBestForActivity].toString().trim() : "any",
        weight: weightVal,
        tags: tagsArray,

        name: idxItem !== -1 && row[idxItem] ? row[idxItem].toString().trim() : "",
        displayName: idxListSubtitle !== -1 && row[idxListSubtitle] ? row[idxListSubtitle].toString().trim() : "",
        desc: idxDescription !== -1 && row[idxDescription] ? row[idxDescription].toString().trim() : "",
        imgUrl: idxImageUrl !== -1 && row[idxImageUrl] ? row[idxImageUrl].toString().trim() : "",
        isWorn: weightTypeVal === 1,
        isConsumable: weightTypeVal === 2
      };
      return itemObj;
    }).filter(i => !!i.item);
  }

  saveCustomItem(item) {
    let masterGearRows = [['Item Name', 'Display Name', 'Weight', 'Category', 'Consumable', 'Worn', 'Icon', 'Description', 'Temp Range', 'Image URL']];
    try {
      const existing = this.getMasterGearValues();
      if (existing && existing.length > 0) {
        masterGearRows = existing;
      }
    } catch (e) {
      console.warn("> [GEAR_REPO] Failed to fetch existing master gear: " + e.message);
    }
    masterGearRows.push([item.name, item.displayName || '', item.weight, item.category, item.isConsumable, item.isWorn, item.icon, item.desc, item.tempRange, item.imgUrl]);

    return this.seedCategory("Master Gear", masterGearRows);
  }

  modifyGearItem(itemName, action) {
    let rows = this.getMasterGearValues();
    if (!rows || rows.length < 1) throw new Error("Master Gear not found.");

    const headers = rows[0].map(h => h.toString().toLowerCase().trim());
    let idxWeightType = headers.indexOf("markedasweighttype");
    if (idxWeightType === -1) {
      headers.push("markedAsWeightType");
      rows[0].push("markedAsWeightType");
      idxWeightType = headers.length - 1;
    }
    const idxName = headers.indexOf("item") !== -1 ? headers.indexOf("item") : headers.indexOf("name");
    if (idxName === -1) throw new Error("Name/Item column not found.");

    let modifiedRows = [rows[0]];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      while (row.length < headers.length) row.push("");
      const rowName = (row[idxName] || "").toString().trim();
      if (rowName.toLowerCase() === itemName.toLowerCase()) {
        if (action === 'delete') {
          continue;
        } else if (action === 'worn') {
          const val = parseInt(row[idxWeightType], 10) || 0;
          row[idxWeightType] = val === 1 ? 0 : 1;
        } else if (action === 'consumable') {
          const val = parseInt(row[idxWeightType], 10) || 0;
          row[idxWeightType] = val === 2 ? 0 : 2;
        } else if (action.indexOf('setWeightType:') === 0) {
          row[idxWeightType] = parseInt(action.substring(14), 10) || 0;
        }
      }
      modifiedRows.push(row);
    }

    this.seedCategory("Master Gear", modifiedRows);
    return { success: true };
  }

  editGearItem(originalItemName, updatedItem) {
    let rows = this.getMasterGearValues();
    if (!rows || rows.length < 1) throw new Error("Master Gear not found.");

    const headers = rows[0].map(h => h.toString().toLowerCase().trim());
    const findIdxOrCreate = (keys, defaultHeaderName) => {
      for (const k of keys) {
        const exactIdx = headers.indexOf(k);
        if (exactIdx !== -1) return exactIdx;
      }
      const idx = headers.findIndex(h => keys.some(k => h.includes(k)));
      if (idx !== -1) return idx;
      headers.push(defaultHeaderName);
      rows[0].push(defaultHeaderName);
      return headers.length - 1;
    };

    const idxBrand = findIdxOrCreate(["brand"], "brand");
    const idxCategory = findIdxOrCreate(["category"], "category");
    const idxDescription = findIdxOrCreate(["description", "desc"], "description");
    const idxImageUrl = findIdxOrCreate(["imageurl", "imageUrl", "img"], "imageUrl");
    const idxItem = findIdxOrCreate(["item", "name"], "item");
    const idxListSubtitle = findIdxOrCreate(["listsubtitle", "listSubtitle", "displayname", "display"], "listSubtitle");
    const idxListTitle = findIdxOrCreate(["listtitle", "listTitle"], "listTitle");
    const idxMarkedAsWeightType = findIdxOrCreate(["markedasweighttype", "markedAsWeightType"], "markedAsWeightType");
    const idxPrice = findIdxOrCreate(["price"], "price");
    const idxQuantity = findIdxOrCreate(["quantity"], "quantity");
    const idxUnit = findIdxOrCreate(["unit"], "unit");
    const idxUrl = findIdxOrCreate(["url"], "url");
    const idxBestForTemp = findIdxOrCreate(["bestfortemp", "bestForTemp", "temperature"], "bestForTemp");
    const idxBestForActivity = findIdxOrCreate(["bestforactivity", "bestForActivity", "activity"], "bestForActivity");
    const idxWeight = findIdxOrCreate(["weight"], "weight");
    const idxTags = findIdxOrCreate(["tags", "tag"], "tags");

    let found = false;
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      while (row.length < headers.length) row.push("");
      const rowName = (row[idxItem] || "").toString().trim();
      if (rowName.toLowerCase() === originalItemName.toLowerCase()) {
        row[idxBrand] = updatedItem.brand || "";
        row[idxCategory] = updatedItem.category || "";
        row[idxDescription] = updatedItem.description || updatedItem.desc || "";
        row[idxImageUrl] = updatedItem.imageUrl || updatedItem.imgUrl || "";
        row[idxItem] = updatedItem.item || updatedItem.name || "";
        row[idxListSubtitle] = updatedItem.listSubtitle || updatedItem.displayName || "";
        row[idxListTitle] = updatedItem.listTitle || "";
        row[idxMarkedAsWeightType] = updatedItem.markedAsWeightType !== undefined ? updatedItem.markedAsWeightType : (updatedItem.isWorn ? 1 : (updatedItem.isConsumable ? 2 : 0));
        row[idxPrice] = updatedItem.price || "";
        row[idxQuantity] = updatedItem.quantity !== undefined ? updatedItem.quantity : 1;
        row[idxUnit] = updatedItem.unit || "g";
        row[idxUrl] = updatedItem.url || "";
        row[idxBestForTemp] = updatedItem.bestForTemp || "any";
        row[idxBestForActivity] = updatedItem.bestForActivity || "any";
        row[idxWeight] = updatedItem.weight;
        row[idxTags] = Array.isArray(updatedItem.tags) ? updatedItem.tags.join(", ") : (updatedItem.tags || "");
        found = true;
        break;
      }
    }
    if (!found) throw new Error("Item not found in database.");

    this.seedCategory("Master Gear", rows);
    return { success: true };
  }

  addGearItem(newItem) {
    let rows = this.getMasterGearValues();
    if (!rows || rows.length < 1) {
      rows = [["brand", "category", "description", "imageUrl", "item", "listSubtitle", "listTitle", "markedAsWeightType", "price", "quantity", "unit", "url", "bestForTemp", "bestForActivity", "weight", "tags"]];
    }

    const headers = rows[0].map(h => h.toString().toLowerCase().trim());
    const findIdxOrCreate = (keys, defaultHeaderName) => {
      for (const k of keys) {
        const exactIdx = headers.indexOf(k);
        if (exactIdx !== -1) return exactIdx;
      }
      const idx = headers.findIndex(h => keys.some(k => h.includes(k)));
      if (idx !== -1) return idx;
      headers.push(defaultHeaderName);
      rows[0].push(defaultHeaderName);
      return headers.length - 1;
    };

    const idxBrand = findIdxOrCreate(["brand"], "brand");
    const idxCategory = findIdxOrCreate(["category"], "category");
    const idxDescription = findIdxOrCreate(["description", "desc"], "description");
    const idxImageUrl = findIdxOrCreate(["imageurl", "imageUrl", "img"], "imageUrl");
    const idxItem = findIdxOrCreate(["item", "name"], "item");
    const idxListSubtitle = findIdxOrCreate(["listsubtitle", "listSubtitle", "displayname", "display"], "listSubtitle");
    const idxListTitle = findIdxOrCreate(["listtitle", "listTitle"], "listTitle");
    const idxMarkedAsWeightType = findIdxOrCreate(["markedasweighttype", "markedAsWeightType"], "markedAsWeightType");
    const idxPrice = findIdxOrCreate(["price"], "price");
    const idxQuantity = findIdxOrCreate(["quantity"], "quantity");
    const idxUnit = findIdxOrCreate(["unit"], "unit");
    const idxUrl = findIdxOrCreate(["url"], "url");
    const idxBestForTemp = findIdxOrCreate(["bestfortemp", "bestForTemp", "temperature"], "bestForTemp");
    const idxBestForActivity = findIdxOrCreate(["bestforactivity", "bestForActivity", "activity"], "bestForActivity");
    const idxWeight = findIdxOrCreate(["weight"], "weight");
    const idxTags = findIdxOrCreate(["tags", "tag"], "tags");

    // Check duplicate
    const newName = (newItem.item || newItem.name || "").toString().trim();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const rowName = (row[idxItem] || "").toString().trim();
      if (rowName.toLowerCase() === newName.toLowerCase()) {
        throw new Error("An item with this name already exists in your Gear Closet.");
      }
    }

    const newRow = new Array(headers.length).fill("");
    newRow[idxBrand] = newItem.brand || "";
    newRow[idxCategory] = newItem.category || "";
    newRow[idxDescription] = newItem.description || newItem.desc || "";
    newRow[idxImageUrl] = newItem.imageUrl || newItem.imgUrl || "";
    newRow[idxItem] = newName;
    newRow[idxListSubtitle] = newItem.listSubtitle || newItem.displayName || "";
    newRow[idxListTitle] = newItem.listTitle || "";
    newRow[idxMarkedAsWeightType] = newItem.markedAsWeightType !== undefined ? newItem.markedAsWeightType : (newItem.isWorn ? 1 : (newItem.isConsumable ? 2 : 0));
    newRow[idxPrice] = newItem.price || "";
    newRow[idxQuantity] = newItem.quantity !== undefined ? newItem.quantity : 1;
    newRow[idxUnit] = newItem.unit || "g";
    newRow[idxUrl] = newItem.url || "";
    newRow[idxBestForTemp] = newItem.bestForTemp || "any";
    newRow[idxBestForActivity] = newItem.bestForActivity || "any";
    newRow[idxWeight] = newItem.weight || 0;
    newRow[idxTags] = Array.isArray(newItem.tags) ? newItem.tags.join(", ") : (newItem.tags || "");

    rows.push(newRow);
    this.seedCategory("Master Gear", rows);
    return { success: true };
  }

  bulkModifyGear(itemNames, action) {
    let rows = this.getMasterGearValues();
    if (!rows || rows.length < 1) throw new Error("Master Gear not found.");

    const headers = rows[0].map(h => h.toString().toLowerCase().trim());
    let idxWeightType = headers.indexOf("markedasweighttype");
    if (idxWeightType === -1) {
      headers.push("markedAsWeightType");
      rows[0].push("markedAsWeightType");
      idxWeightType = headers.length - 1;
    }
    const idxName = headers.indexOf("item") !== -1 ? headers.indexOf("item") : headers.indexOf("name");
    if (idxName === -1) throw new Error("Name/Item column not found.");

    const namesSet = new Set(itemNames.map(n => n.toLowerCase().trim()));
    let modifiedRows = [rows[0]];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      while (row.length < headers.length) row.push("");
      const rowName = (row[idxName] || "").toString().trim();
      if (namesSet.has(rowName.toLowerCase())) {
        if (action === 'delete') {
          continue;
        } else if (action === 'worn') {
          const val = parseInt(row[idxWeightType], 10) || 0;
          row[idxWeightType] = val === 1 ? 0 : 1;
        } else if (action === 'consumable') {
          const val = parseInt(row[idxWeightType], 10) || 0;
          row[idxWeightType] = val === 2 ? 0 : 2;
        } else if (action.indexOf('setWeightType:') === 0) {
          row[idxWeightType] = parseInt(action.substring(14), 10) || 0;
        }
      }
      modifiedRows.push(row);
    }

    this.seedCategory("Master Gear", modifiedRows);
    return { success: true };
  }

  _invalidateCache() {
    const newTs = Date.now().toString();
    PropertiesService.getScriptProperties().setProperty("LAST_SYNC_TIMESTAMP", newTs);
  }
}

/**
 * Legacy Sync Wrapper
 */
function importPackWizardCSV(csvInput) {
  try {
    const data = Utilities.parseCsv(csvInput);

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

    const rows = [
      ['item', 'category', 'weight', 'brand', 'price', 'description', 'markedAsWeightType']
    ];
    items.forEach(it => {
      rows.push([
        it.name,
        it.category,
        it.weight,
        it.brand,
        it.price,
        it.description,
        0
      ]);
    });

    ServiceRegistry.getGearRepository().seedCategory("Master Gear", rows);
    return { status: `Imported ${items.length} items directly to the database.` };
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

    const syncDate = new Date().toLocaleString();
    const rows = [
      ['item', 'category', 'weight', 'brand', 'model', 'lastSynced']
    ];
    items.forEach(it => {
      rows.push([
        it.name || 'Unnamed Item',
        it.category || 'Uncategorized',
        parseFloat(it.weight) || 0,
        it.brand || '-',
        it.model || '-',
        syncDate
      ]);
    });

    ServiceRegistry.getGearRepository().seedCategory("Master Gear", rows);
    return { status: `Successfully loaded ${items.length} items directly to the database.` };
  } catch (e) { return ErrorHandler.format(e); }
}

/**
 * Imports a batch of gear items into the Master Gear Library.
 * If isFirstBatch is true, initializes a new library with the correct headers.
 */
function importGearBatch(headers, batchRows, isFirstBatch) {
  try {
    let rows = [headers];
    if (!isFirstBatch) {
      const existing = ServiceRegistry.getGearRepository().getMasterGearValues();
      if (existing && existing.length > 0) {
        rows = existing;
      }
    }

    batchRows.forEach(row => {
      rows.push(row);
    });

    ServiceRegistry.getGearRepository().seedCategory("Master Gear", rows);
    return true;
  } catch (e) {
    throw new Error("Server import error: " + e.message);
  }
}