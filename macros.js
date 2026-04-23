/**
 * @typedef {Object} WeatherSlot
 * @property {number} temp - Actual temperature in Celsius
 * @property {number} feel - Perceived temperature in Celsius
 * @property {number} wind - Wind speed in km/h
 * @property {number|null} gust - Wind gust in km/h
 * @property {number} rain - Probability of precipitation (0-100)
 * @property {number} humidity - Relative humidity (0-100)
 * @property {number} uvi - UV Index
 * @property {string} condition - Weather condition (e.g., "Rain", "Clear")
 * @property {string} thermalIcon - HTML span with tooltip
 */

/**
 * @typedef {Object} BriefingData
 * @property {string} title - The header title for the briefing
 * @property {string} color - The severity color (green, yellow, red)
 * @property {Array<string>} lines - Individual lines of the report
 * @property {number} score - The mission score (0-100)
 */

/**
 * CONFIGURATION: Centralized "Magic Numbers" for easy tuning
 */
const CONFIG = {
  AVG_ITEM_WEIGHT: 0.380, // kg
  THRESHOLDS: [
    { max: 0, label: "<0°C" }, { max: 2, label: "0–2°C" }, { max: 5, label: "2–5°C" },
    { max: 8, label: "5–8°C" }, { max: 12, label: "8–12°C" }, { max: 15, label: "12–15°C" },
    { max: 18, label: "15–18°C" },
    { max: 99, label: ">18º" } // Ensure any high temp maps to the top gear tier
  ],
  DOG: {
    WATER_BASE: 40, // ml per kg per day (base)
  },
  WEATHER: {
    CACHE_VERSION: "weather_v4",
    CACHE_TTL: 900 // 15 mins
  },
  SHEETS: {
    CLOTHING: "Clothing & Activities",
    SLEEP: "Sleep System"
  },
  BASE_GEAR: [
    { name: "Backpack 🎒", weight: 0.85 }, 
    { name: "Stakes 📍", weight: 0.08 },
    { name: "Ground Sheet / Net 🕸️", weight: 0.15 },
    { name: "Headlamp 🔦", weight: 0.06 }, 
    { name: "First Aid Kit 🩹", weight: 0.12 }, 
    { name: "Water Filter 💧", weight: 0.09 },
    { name: "Powerbank 🔋", weight: 0.22 }, 
    { name: "Microfiber Towel 🧼", weight: 0.04 },
    { name: "Toothbrush & Paste 🪥", weight: 0.03 }
  ]
};

const MANUAL_TEMP_BUCKETS = {
  gt18: { label: ">18º", temp: 21 },
  range15_18: { label: "15–18°C", temp: 16 },
  range12_15: { label: "12–15°C", temp: 13 },
  range8_12: { label: "8–12°C", temp: 10 },
  range5_8: { label: "5–8°C", temp: 6 },
  range2_5: { label: "2–5°C", temp: 3 },
  range0_2: { label: "0–2°C", temp: 1 },
  lt0: { label: "<0°C", temp: -1 }
};

function normalizeManualTempValue(value) {
  // Handle case where value might contain legacy symbols like º or en-dash
  if (typeof value !== 'string') return "gt18";
  const cleanValue = value.replace('º', '').replace('\u00ba', '').replace('\u2013', '-');
  if (Object.prototype.hasOwnProperty.call(MANUAL_TEMP_BUCKETS, cleanValue)) return cleanValue;
  for (const key in MANUAL_TEMP_BUCKETS) {
    if (MANUAL_TEMP_BUCKETS[key].label.replace('º', '').replace('\u2013', '-') === cleanValue) return key;
  }
  return "gt18";
}

function getRepresentativeTempForRange(value) {
  return MANUAL_TEMP_BUCKETS[normalizeManualTempValue(value)].temp;
}

function getManualTempLabel(value) {
  return MANUAL_TEMP_BUCKETS[normalizeManualTempValue(value)].label;
}

/**
 * Run this function from the Apps Script editor to verify your API Key.
 * Check the 'Execution log' at the bottom for results.
 */
function verifyOpenWeatherKey() {
  const key = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
  
  if (!key) {
    console.error("❌ OPENWEATHER_KEY is missing from Script Properties.");
    return "Missing Key";
  }
  
  // Show first 4 characters for security verification
  console.log("🔍 Key found in properties (starts with: " + key.substring(0, 4) + "...)");

  try {
    const response = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}`, {
      muteHttpExceptions: true
    });
    
    const code = response.getResponseCode();
    const data = JSON.parse(response.getContentText());

    if (code === 200) {
      console.log("✅ SUCCESS: API Key is valid and connection is active.");
      return "Valid Key";
    } else {
      console.error("❌ API ERROR (" + code + "): " + (data.message || "Unknown error"));
      return "Invalid Key: " + (data.message || code);
    }
  } catch (e) {
    console.error("❌ FETCH FAILED: " + e.toString());
    return "Connection Error";
  }
}

function getLocationLabel(cityInput) {
  if (typeof cityInput === "string") return cityInput || "Manual Location";
  return "Manual Location";
}

/**
 * Helper to wrap advice in a UI-friendly card with an optional header.
 */
function wrapAdv(text, type = 'info', title = '') {
  const titleHtml = title ? `<div class="advice-card-title">${title}</div>` : '';
  return `<div class="advice-card advice-${type}">${titleHtml}${text}</div>`;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🏔️ Trip Planner')
      .addItem('🔍 Calculate my gear', 'showGearDialog')
      .addSeparator()
      .addItem('🔄 Sync from PackWizard', 'showSyncDialog')
      .addToUi();
}

function showGearDialog() {
  var html = HtmlService.createHtmlOutputFromFile('Dialog')
      .setWidth(700)
      .setHeight(850); 
  SpreadsheetApp.getUi().showModalDialog(html, 'Trip Planner');
}

function showSyncDialog() {
  var html = HtmlService.createHtmlOutputFromFile('SyncDialog')
      .setWidth(500)
      .setHeight(450);
  SpreadsheetApp.getUi().showModalDialog(html, 'Sync PackWizard Library');
}

function doGet() {
  // This serves your 'index.html' file (or whatever your HTML file is named)
  return HtmlService.createTemplateFromFile('Dialog') // Change 'index' to your HTML filename
      .evaluate()
      .setTitle('Trip Planner & Gear Calc')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL) // Extra compatibility
      .addMetaTag('viewport', 'width=device-width, initial-scale=1'); // CRITICAL for mobile
}

/**
 * Imports PackWizard CSV data into the "Master Gear" sheet.
 * Handles unit conversion to kg automatically.
 */
function importPackWizardCSV(csvInput) {
  try {
    const data = Utilities.parseCsv(csvInput);
    if (data.length < 2) throw new Error("CSV data appears to be empty or invalid.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName("Master Gear");
    if (!sheet) sheet = ss.insertSheet("Master Gear");
    
    const rowsRaw = data.slice(1);
    if (rowsRaw.length === 0) return "CSV contains only headers, no data imported.";

    sheet.clear();

    // Map headers to indices to be resilient against column order changes
    const headers = data[0].map(h => h.toLowerCase().trim());
    
    // Robustness check: Ensure required columns exist
    const required = ["weight", "unit"];
    const missing = required.filter(col => headers.indexOf(col) === -1 && headers.indexOf("weight unit") === -1);
    if (headers.indexOf("item") === -1 && headers.indexOf("name") === -1) missing.push("item/name");
    if (missing.length > 0) throw new Error("Missing required columns in CSV: " + missing.join(", "));

    const idx = {
      name: headers.indexOf("item") !== -1 ? headers.indexOf("item") : headers.indexOf("name"),
      cat: headers.indexOf("category") !== -1 ? headers.indexOf("category") : headers.indexOf("cat"),
      weight: headers.indexOf("weight"),
      unit: headers.indexOf("unit") !== -1 ? headers.indexOf("unit") : headers.indexOf("weight unit"),
      brand: headers.indexOf("brand"),
      model: headers.indexOf("description") !== -1 ? headers.indexOf("description") : headers.indexOf("model")
    };

    const rows = rowsRaw.map(row => {
      let w = parseFloat(row[idx.weight]) || 0;
      let unit = idx.unit !== -1 ? row[idx.unit].toLowerCase() : "kg";
      
      // Normalize to kg
      if (unit === "g") w = w / 1000;
      else if (unit === "oz") w = w * 0.0283495;
      else if (unit === "lb") w = w * 0.453592;

      return [
        row[idx.name] || "Unnamed Item",
        row[idx.cat] || "Uncategorized",
        w.toFixed(3),
        row[idx.brand] || "-",
        row[idx.model] || "-"
      ];
    });

    const syncDate = new Date().toLocaleString();
    const outputHeaders = [["Name", "Category", "Weight (kg)", "Brand", "Model", "Last Synced: " + syncDate]];
    
    sheet.getRange(1, 1, 1, outputHeaders[0].length).setValues(outputHeaders).setFontWeight("bold").setBackground("#d9ead3");
    sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    sheet.autoResizeColumns(1, outputHeaders[0].length);

    return `Successfully imported ${rows.length} items into 'Master Gear'. Units normalized to KG.`;
  } catch (e) {
    return "Error: " + e.toString();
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
    
    let sheet = ss.getSheetByName("Master Gear");
    if (!sheet) {
      sheet = ss.insertSheet("Master Gear");
    }
    
    sheet.clear();
    
    // Define headers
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

    if (rows.length > 0) {
      sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
      sheet.autoResizeColumns(1, headers[0].length);
    }

    return `Successfully loaded ${rows.length} items into 'Master Gear'.`;
  } catch (e) {
    return "Error: " + e.toString();
  }
}

function getGearData(activity, manualTemp, cityInput, weatherMode, sleepMode, duration, dogComing, userWeight, dogWeight, forceRefresh = false, startDate = "0", weatherProvider = "owm") {
  try {
    console.log(`🚀 Starting gear calculation for ${activity} at ${cityInput || 'Manual'}`);
    
    // Save parameters for persistence across refreshes
    const missionParams = {
      activity, manualTemp, cityInput, sleepMode,
      duration, dogComing, userWeight, dogWeight, startDate, weatherMode, weatherProvider
    };

    try {
      PropertiesService.getUserProperties().setProperty('LAST_MISSION_STATE', JSON.stringify(missionParams));
    } catch (err) {
      console.error("Failed to save mission state:", err);
    }

    // Helper to safely get sheets
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    const getSheet = (name) => {
      const sheet = ss.getSheetByName(name);
      if (!sheet) throw new Error(`Sheet "${name}" not found. Please check CONFIG.`);
      return sheet;
    };

    var weather = (weatherMode === 'live' || weatherMode === 'mock') ? WeatherInteractor.getWeatherData(cityInput, forceRefresh, weatherMode, weatherProvider) : null;

    const normalizedManualTemp = normalizeManualTempValue(manualTemp);
    const manualTempLabel = getManualTempLabel(normalizedManualTemp);

    var gearRange = manualTempLabel;
    var tempUsedText = "";
    var targetTemp = 0;
    var context = "Manual";

    const isHighIntensity = activity.toLowerCase().includes("running") || activity.toLowerCase().includes("cycling");
    const intensityTxt = isHighIntensity ? "High Intensity" : "Standard Intensity";

    const startIdx = parseInt(startDate) || 0;

    if (weather) {
      const mDay1 = weather.days[startIdx];
      if (mDay1) {
      if (duration === 'quick') {
        const slot = (startIdx === 0) ? weather.current : mDay1.start;
        targetTemp = parseInt(slot.feel);
        context = (startIdx === 0) ? "Current temp" : "Start temp";
      } else if (duration === 'day') {
        targetTemp = parseInt(mDay1.peak.feel);
        context = "Peak temp";
      } else {
        // Find the lowest temperature across all relevant mission windows
        let temps = [parseInt(mDay1.peak.feel), parseInt(mDay1.cold.feel)];
        if (weather.days[startIdx + 1]) {
          temps.push(parseInt(weather.days[startIdx + 1].cold.feel));
          temps.push(parseInt(weather.days[startIdx + 1].peak.feel));
        }
        targetTemp = Math.min(...temps);
        context = "Mission Min";
      }

      // 2. Map the temperature to Gear Tier
      const tempVal = parseFloat(targetTemp);
      let match = CONFIG.THRESHOLDS.find(t => tempVal <= t.max);
      gearRange = match ? match.label : ">18º";

      // 3. UI Label: Use Actual Temperature for reporting clarity
      // Example: "Standard Intensity | 26°C (Current temp)"
      tempUsedText = `${intensityTxt} | ${targetTemp}°C (${context})`;
      } else {
        targetTemp = NaN;
        tempUsedText = `${intensityTxt} | --°C (Weather Error)`;
        context = "Error";
      }
    } else {
      // Improve manual mode context labels based on duration
      if (duration === 'quick') context = "Current temp";
      else if (duration === 'day') context = "Peak temp";
      else context = "Min temp";

      tempUsedText = `${intensityTxt} | ${manualTempLabel} (${context})`;
      targetTemp = getRepresentativeTempForRange(normalizedManualTemp);
    }

    var result = {
      activity: activity,
      tempUsed: targetTemp || 0,
      tempUsedText: tempUsedText,
      context: context || "Manual",
      weather: weather,
      statusHtml: "", // Will be filled below
      adviceHtml: "", // Will be filled below
      clothing: { active: "-", static: "-", shell: "-", bottoms: "-", gloves: "-", acc: "-" },
      dog: { active: "-", sleep: "-" },
      sleep: { pad: "-", bag: "-", base: "-", tent: "-" }, 
      totalList: [],
      sleepMode: sleepMode,
      duration: duration,
      dogComing: dogComing,
      userWeight: userWeight,
      dogWeight: dogWeight,
      weatherMode: weatherMode, // Store the weather mode in the result
      startDate: startDate,
      locationLabel: weather ? "" : getLocationLabel(cityInput),
      timestamp: Date.now(),
      weight: "0.00",
      weightType: "actual"
    };

    var totalWeight = 0;

    var searchAct = activity.toLowerCase().trim();
    var searchTmp = gearRange.replace(/\s+/g, '').toLowerCase(); // Remove all spaces

    // 2. FETCH CLOTHING
    var clothData = getSheet(CONFIG.SHEETS.CLOTHING).getDataRange().getValues();
    var foundClothing = { active: "-", static: "-", shell: "-", bottoms: "-", gloves: "-", acc: "-" };
    var foundDogActive = "-";

    for (var i = 1; i < clothData.length; i++) {
      // Activity is column 0, Min Temp is column 1
      var cellAct = clothData[i][0] ? clothData[i][0].toString().toLowerCase() : "";
      var cellTmp = clothData[i][1] ? clothData[i][1].toString().replace(/\s+/g, '').toLowerCase() : "";

      if (cellAct.includes(searchAct) && cellTmp === searchTmp) {
        foundClothing = {
          active: clothData[i][2] || "-",
          static: clothData[i][3] || "-",
          shell: clothData[i][4] || "-",
          bottoms: clothData[i][5] || "-",
          gloves: clothData[i][6] || "-",
          acc: clothData[i][7] || "-"
        };
        
        // Accumulate weights if they exist in Column K (Index 10)
        if (!isNaN(parseFloat(clothData[i][10]))) totalWeight += clothData[i][10];
        foundDogActive = clothData[i][8] || "-";
        break;
      }
    }
    result.clothing = foundClothing;
    result.dog.active = foundDogActive;

    // 3. FETCH SLEEP SYSTEM (Sheet: Sleep System)
    var foundSleep = { pad: "-", bag: "-", base: "-", tent: "-", acc: "-" };
    var foundDogSleep = "-";

    if (sleepMode === "none") {
      // If "none", ensure sleep items are cleared
      foundSleep = { pad: "-", bag: "-", base: "-", tent: "-", acc: "-" };
      foundDogSleep = "-";
    } else {
      var sleepData = getSheet(CONFIG.SHEETS.SLEEP).getDataRange().getValues();
      // Determine which table to use
      // Comfort is usually the first table (Rows 1-9)
      // Ultralight is usually the second table (Starts after the second "Min Temp" header)
      var tableStart = 1;
      if (sleepMode === "ultralight") {
        var headersFound = 0;
        for (var k = 0; k < sleepData.length; k++) {
          if (sleepData[k][0].toString().includes("Min Temp")) {
            headersFound++;
            if (headersFound === 2) { tableStart = k + 1; break; }
          }
        }
      }

      for (var j = tableStart; j < sleepData.length; j++) {
        var sTemp = sleepData[j][0] ? sleepData[j][0].toString().toLowerCase().trim() : "";
        if (sTemp === "") break; // End of table
        if (sTemp === searchTmp) {
          foundSleep = {
            pad: sleepData[j][1] || "-",
            tent: sleepData[j][2] || "-",
            bag: sleepData[j][3] || "-",
            base: (sleepData[j][4] || "-") + " + " + (sleepData[j][5] || "-"),
            acc: (sleepData[j][6] || "-")
          };
          
          // Accumulate weight from Sleep System Column I (Index 8)
          if (!isNaN(parseFloat(sleepData[j][8]))) totalWeight += sleepData[j][8];
          foundDogSleep = sleepData[j][7] || "-";
          break;
        }
      }
    }
    result.sleep = foundSleep;
    result.dog.sleep = foundDogSleep;

    // --- DYNAMIC EXTRA GEAR SCAN ---
    let extraC = [];
    let extraD = [];
    
    // Extract numeric values for hazard checking
    let peakRain = 0;
    let peakWind = 0;
    if (weather) {
      const slots = [weather.current, weather.days[startIdx].peak, weather.days[startIdx].cold];
      if (duration === 'overnight' && weather.days[startIdx + 1]) {
        slots.push(weather.days[startIdx + 1].peak, weather.days[startIdx + 1].cold);
      }
      slots.forEach(s => {
        if (!s) return;
        peakRain = Math.max(peakRain, parseInt(s.rain) || 0);
        peakWind = Math.max(peakWind, parseInt(s.wind) || 0);
      });
    }

    if (peakRain > 40) { extraC.push("Waterproof shell"); extraD.push("Rain cape"); }
    if (peakWind > 25) { extraC.push("Hard-shell layer"); extraD.push("Wind blocker"); }
    if (targetTemp > 30) { extraC.push("Sun hoodie"); extraD.push("Cooling bandana"); }
    
    result.clothing.extra = extraC.length > 0 ? extraC.join(" + ") : "-";
    result.dog.extra = extraD.length > 0 ? extraD.join(" + ") : "-";

    // Check for Headlamp in current gear selection
    const allGearStrings = [
      ...Object.values(result.clothing),
      ...Object.values(result.sleep),
      result.dog.active,
      result.dog.sleep
    ].join(" ").toLowerCase();
    
    // Check sheet results + base gear list (which currently includes Headlamp)
    const hasHeadlamp = allGearStrings.includes("headlamp") || CONFIG.BASE_GEAR.some(g => g.name.toLowerCase().includes("headlamp")); 

    // Now call getAdvice with headlamp status
    var adviceObj = getAdvice(weather, duration, targetTemp, weatherMode, activity, dogComing, tempUsedText, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate);
    result.statusHtml = adviceObj.status;
    result.briefingHtml = adviceObj.briefing;
    result.adviceHtml = adviceObj.advice;

    // 3. LIST & WEIGHT CALCULATION
    var items = [
      result.clothing.active, result.clothing.static, result.clothing.shell, 
      result.clothing.bottoms, result.clothing.gloves, result.clothing.acc, 
      result.sleep.pad, result.sleep.bag, result.sleep.base, result.sleep.tent,
      result.dog.active, result.dog.sleep
    ];
    
    // Base gear for every mission
    // Initialize with a shallow copy of base gear to keep the global config immutable
    var uniqueList = [...CONFIG.BASE_GEAR];

    // --- DYNAMIC HYDRATION LOGIC (Add to Checklist) ---
    const durHours = duration === 'quick' ? 3 : (duration === 'day' ? 8 : 24);
    let hWR = 5, dWR = 2.5, hCR = 3.5, dCR = 3; // Base rates (per kg/hr)
    if (searchAct.includes("run") || searchAct.includes("cycl")) { hWR = 10; dWR = 8; hCR = 9; dCR = 12; }
    else if (searchAct.includes("hike")) { hWR = 7; dWR = 5; hCR = 5.5; dCR = 7; }

    // Env adjustments (matching UI logic)
    const nutritionTemp = targetTemp || 0;
    if (nutritionTemp >= 28) { hWR *= 1.6; dWR *= 1.8; }
    else if (nutritionTemp > 25) { hWR *= 1.3; dWR *= 1.5; }

    const totalHumanWaterL = (hWR * userWeight * durHours) / 1000;
    uniqueList.push({ name: `💧 Water (Human): ${totalHumanWaterL.toFixed(1)}L`, weight: totalHumanWaterL, consumable: true });

    const totalHumanCals = Math.round(hCR * userWeight * durHours);
    const humanFoodWeight = totalHumanCals / 4000; // Heuristic: ~4kcal/g for trail food
    uniqueList.push({ name: `🍎 Food (Human): ${totalHumanCals.toLocaleString()} kcal`, weight: parseFloat(humanFoodWeight.toFixed(2)), consumable: true });

    if (dogComing && dogWeight > 0) {
      const totalDogWaterL = (dWR * dogWeight * durHours) / 1000;
      uniqueList.push({ name: `🐾 Water (Dog): ${totalDogWaterL.toFixed(1)}L`, weight: totalDogWaterL, consumable: true });

      const totalDogCals = Math.round(dCR * dogWeight * durHours);
      const dogFoodWeight = totalDogCals / 3500; // Heuristic: ~3.5kcal/g for high-density kibble
      uniqueList.push({ name: `🦴 Food (Dog): ${totalDogCals.toLocaleString()} kcal`, weight: parseFloat(dogFoodWeight.toFixed(2)), consumable: true });
    }

    // Dynamic Sun Protection: Triggers when UV Index is High (>= 6)
    const currentUvi = (weather && weather.current) ? (weather.current.uvi || 0) : 0;
    const peakUvi = (weather && weather.peak) ? (weather.peak.uvi || 0) : 0;
    const activeUvi = (duration === 'quick') ? currentUvi : peakUvi;

    if (activeUvi >= 6) {
      uniqueList.push({ name: "Sunscreen 🧴", weight: 0.05 });
      uniqueList.push({ name: "Lip Balm (SPF) 💄", weight: 0.01 });
    }

    items.forEach(function(val) {
      if (!val || val === "-" || val === "None" || val === "No gear found" || val.trim() === "") return;
      val.toString().split("+").forEach(function(item) {
        var clean = item.trim();
        if (clean && !uniqueList.some(i => i.name === clean)) {
          uniqueList.push({ name: clean, weight: CONFIG.AVG_ITEM_WEIGHT });
        }
      });
    });

    result.totalList = uniqueList;
    
    // Use actual weight if found, otherwise use a smarter estimate
    const calcWeight = uniqueList.reduce((acc, item) => acc + item.weight, 0);
    result.weight = calcWeight.toFixed(2);
    result.weightType = totalWeight > 0 ? "measured" : "estimated";

    // Save the successful result for instant restoration on refresh
    try {
      PropertiesService.getUserProperties().setProperty('LAST_RESULT', JSON.stringify(result));
    } catch (err) {
      console.error("Failed to save result state:", err);
    }

    return result;
  } catch(e) { return { error: e.toString() }; }
}

/**
 * BASE WEATHER PROVIDER
 * Defines the interface for all weather service implementations.
 */
class BaseWeatherProvider {
  fetch(location) { throw new Error("Method 'fetch()' must be implemented."); }
  normalize(data) { throw new Error("Method 'normalize()' must be implemented."); }
  formatSlot(match, isRealTime) { throw new Error("Method 'formatSlot()' must be implemented."); }
  reverseGeocode(lat, lon) { return `${lat.toFixed(4)}, ${lon.toFixed(4)}`; }
}

/**
 * OPENWEATHERMAP PROVIDER
 */
class OpenWeatherMapProvider extends BaseWeatherProvider {
  constructor() {
    super();
    this.apiKey = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
    if (!this.apiKey) throw new Error("OPENWEATHER_KEY is missing from Script Properties.");
  }

  fetch(locationParams) {
    let urlQuery = locationParams.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/)
      ? `lat=${locationParams.split(',')[0].trim()}&lon=${locationParams.split(',')[1].trim()}`
      : `q=${encodeURIComponent(locationParams)}`;

    const currentRes = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?${urlQuery}&appid=${this.apiKey}&units=metric`);
    const current = JSON.parse(currentRes.getContentText());
    if (currentRes.getResponseCode() !== 200) throw new Error(`OWM Current Error: ${current.message}`);

    const forecastRes = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/forecast?lat=${current.coord.lat}&lon=${current.coord.lon}&appid=${this.apiKey}&units=metric`);
    const forecast = JSON.parse(forecastRes.getContentText());
    if (forecastRes.getResponseCode() !== 200) throw new Error(`OWM Forecast Error: ${forecast.message}`);

    return { current, forecast };
  }

  normalize(data) {
    const { current, forecast } = data;
    const list = forecast.list || [];
    const tzOffset = forecast.city.timezone || 0;

    const getLocalDate = (dt) => { // Helper function for date formatting
      const d = new Date((dt + tzOffset) * 1000);
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    };
    const getTime = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return String(d.getUTCHours()).padStart(2, '0') + ":" + String(d.getUTCMinutes()).padStart(2, '0');
    };

    const dateList = [0, 1, 2, 3].map(offset => getLocalDate(current.dt + offset * 86400));

    const days = dateList.map((dateStr, idx) => {
      const blocks = list.filter(item => getLocalDate(item.dt) === dateStr); // Filter forecast blocks for this specific day
      if (blocks.length === 0 && idx > 0) return null;

      let peakBlock = blocks[0], coldBlock = blocks[0], middayBlock = blocks[0];
      let maxT = blocks[0]?.main.temp ?? current.main.temp;
      let minT = blocks[0]?.main.temp ?? current.main.temp;

      blocks.forEach(b => {
        if (b.main.temp > maxT) { maxT = b.main.temp; peakBlock = b; } // Find peak temp block
        if (b.main.temp < minT) { minT = b.main.temp; coldBlock = b; } // Find cold temp block
        if (idx > 0) {
          const bHour = new Date((b.dt + tzOffset) * 1000).getUTCHours();
          const mHour = middayBlock ? new Date((middayBlock.dt + tzOffset) * 1000).getUTCHours() : 99;
          if (Math.abs(bHour - 12) < Math.abs(mHour - 12)) middayBlock = b;
        }
      });

      const startSlot = (idx === 0) ? (blocks[0] || null) : middayBlock;
      
      // Extract next forecast slots for "Quick Out" hourly pivot
      // Filter against actual real-time to ensure we only show future blocks
      const nowSecs = Math.floor(Date.now() / 1000);
      const hourlySource = (idx === 0) ? list.filter(b => b.dt > nowSecs).sort((a, b) => a.dt - b.dt) : blocks;
      
      const hourly = hourlySource.slice(0, 4).map(b => ({
        slot: this.formatSlot(b),
        time: getTime(b.dt),
        dt: b.dt,
        delta: Math.max(1, Math.round((b.dt - nowSecs) / 3600))
      }));

      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        peak: this.formatSlot(peakBlock || current),
        peakTime: peakBlock ? getTime(peakBlock.dt) : "Now",
        cold: this.formatSlot(coldBlock || current),
        coldTime: coldBlock ? getTime(coldBlock.dt) : "Now",
        start: this.formatSlot(startSlot || current),
        startTime: startSlot ? getTime(startSlot.dt) : "Now",
        hourly: hourly
      };
    }).filter(d => d !== null);
    
    const sunset = (current.sys?.sunset) || (forecast.city?.sunset);
    const sunrise = (current.sys?.sunrise) || (forecast.city?.sunrise);
    const daylightSecs = sunset - sunrise;

    return {
      location: current.name,
      cityId: current.id,
      sunset: getTime(sunset), // Formatted sunset time
      sunrise: getTime(sunrise), // Formatted sunrise time
      sunriseRaw: sunrise,
      sunsetRaw: sunset,
      dt: current.dt,
      daylight: `${Math.floor(daylightSecs / 3600)}h ${Math.floor((daylightSecs % 3600) / 60)}m`,
      lastUpdated: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      lastUpdatedRaw: Date.now(),
      days: days,
      current: this.formatSlot(current, true)
    };
  }

  formatSlot(match, isRealTime = false) {
    if (!match) return { temp: "--°C", feel: "--°C", wind: "-- km/h", rain: "--%", humidity: "--%", condition: "Unknown", thermalIcon: "" };
    const feel = Math.round(match.main.feels_like);
    const speed = Math.round(match.wind.speed * 3.6);
    const gust = match.wind.gust ? Math.round(match.wind.gust * 3.6) : null;
    return {
      temp: Math.round(match.main.temp) + "°C",
      feel: feel + "°C",
      wind: speed + " km/h",
      gust: gust,
      rain: isRealTime ? "0%" : (Math.round((match.pop || 0) * 100) + "%"),
      uvi: match.uvi || 0, // UVI is not always present in forecast blocks
      humidity: match.main.humidity + "%",
      condition: match.weather[0]?.main || "",
      thermalIcon: getThermalIcon(feel)
    };
  }

  reverseGeocode(lat, lon) {
    try {
      const res = UrlFetchApp.fetch(`https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${this.apiKey}`);
      const data = JSON.parse(res.getContentText());
      if (data?.length > 0) return `${data[0].name}, ${data[0].country}`;
    } catch (e) { console.error("Geocode failed", e); }
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }
};

/**
 * ACCUWEATHER PROVIDER
 * Implements the 2-step AccuWeather location-key/forecast flow.
 */
class AccuWeatherProvider extends BaseWeatherProvider {
  constructor() {
    super();
    this.apiKey = PropertiesService.getScriptProperties().getProperty("ACCUWEATHER_KEY");
    if (!this.apiKey) throw new Error("ACCUWEATHER_KEY is missing from Script Properties.");
    this.baseUrl = "http://dataservice.accuweather.com";
  }

  fetch(locationParams) {
    // 1. Get Location Key (Search by name or Geoposition)
    let locUrl = `${this.baseUrl}/locations/v1/cities/search?apikey=${this.apiKey}&q=${encodeURIComponent(locationParams)}`;
    const coordMatch = locationParams.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/);
    if (coordMatch) {
      locUrl = `${this.baseUrl}/locations/v1/cities/geoposition/search?apikey=${this.apiKey}&q=${coordMatch[1]},${coordMatch[2]}`;
    }

    const locRes = UrlFetchApp.fetch(locUrl);
    const locData = JSON.parse(locRes.getContentText());
    const location = Array.isArray(locData) ? locData[0] : locData;
    if (!location || !location.Key) throw new Error("AccuWeather: Location not found.");

    const locKey = location.Key;

    // 2. Fetch Current Conditions, Daily (5 days), and Hourly (12 hours)
    const currentRes = UrlFetchApp.fetch(`${this.baseUrl}/currentconditions/v1/${locKey}?apikey=${this.apiKey}&details=true`);
    const current = JSON.parse(currentRes.getContentText())[0];

    const dailyRes = UrlFetchApp.fetch(`${this.baseUrl}/forecasts/v1/daily/5day/${locKey}?apikey=${this.apiKey}&details=true&metric=true`);
    const daily = JSON.parse(dailyRes.getContentText());

    const hourlyRes = UrlFetchApp.fetch(`${this.baseUrl}/forecasts/v1/hourly/12hour/${locKey}?apikey=${this.apiKey}&details=true&metric=true`);
    const hourly = JSON.parse(hourlyRes.getContentText());

    return { location, current, daily, hourly };
  }

  normalize(data) {
    const { location, current, daily, hourly } = data;
    
    const days = daily.DailyForecasts.map((d, idx) => {
      const date = new Date(d.Date);
      const dateLabel = `${date.getDate()}/${date.getMonth() + 1}`;
      
      // Filter hourly slots that fall on this day
      const dayHourly = hourly.filter(h => new Date(h.DateTime).getDate() === date.getDate());

      return {
        dateLabel,
        peak: this.formatSlot(d, 'peak'),
        peakTime: "Day", 
        cold: this.formatSlot(d, 'cold'),
        coldTime: "Night",
        start: dayHourly.length > 0 ? this.formatSlot(dayHourly[0]) : this.formatSlot(d, 'peak'),
        startTime: dayHourly.length > 0 ? new Date(dayHourly[0].DateTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : "Morning",
        hourly: dayHourly.map(h => ({
            slot: this.formatSlot(h),
            time: new Date(h.DateTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
            dt: Math.floor(new Date(h.DateTime).getTime()/1000)
        }))
      };
    });

    const sun = daily.DailyForecasts[0].Sun;

    return {
      location: location.LocalizedName,
      cityId: location.Key,
      sunset: new Date(sun.Set).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
      sunrise: new Date(sun.Rise).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
      sunriseRaw: Math.floor(new Date(sun.Rise).getTime()/1000),
      sunsetRaw: Math.floor(new Date(sun.Set).getTime()/1000),
      dt: Math.floor(Date.now() / 1000),
      daylight: "--", 
      lastUpdated: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      lastUpdatedRaw: Date.now(),
      days,
      current: this.formatSlot(current, 'current')
    };
  }

  formatSlot(match, type = 'hourly') {
    if (!match) return null;
    
    let temp, feel, wind, rain, hum, cond, uvi;

    if (type === 'current') {
      temp = match.Temperature.Metric.Value;
      feel = match.RealFeelTemperature.Metric.Value;
      wind = match.Wind.Speed.Metric.Value;
      rain = match.HasPrecipitation ? 100 : 0;
      hum = match.RelativeHumidity;
      cond = match.WeatherText;
      uvi = match.UVIndex;
    } else if (type === 'peak' || type === 'cold') {
      const isPeak = type === 'peak';
      const block = isPeak ? match.Day : match.Night;
      temp = isPeak ? match.Temperature.Maximum.Value : match.Temperature.Minimum.Value;
      feel = isPeak ? match.RealFeelTemperature.Maximum.Value : match.RealFeelTemperature.Minimum.Value;
      wind = block.Wind.Speed.Value;
      rain = block.PrecipitationProbability;
      hum = block.RelativeHumidity.Average;
      cond = block.IconPhrase;
      uvi = match.AirAndPollen?.find(p => p.Name === 'UVIndex')?.Value || 0;
    } else {
      temp = match.Temperature.Value;
      feel = match.RealFeelTemperature.Value;
      wind = match.Wind.Speed.Value;
      rain = match.PrecipitationProbability;
      hum = match.RelativeHumidity;
      cond = match.IconPhrase;
      uvi = match.UVIndex;
    }

    return {
      temp: Math.round(temp) + "°C",
      feel: Math.round(feel) + "°C",
      wind: Math.round(wind) + " km/h",
      rain: rain + "%",
      humidity: hum + "%",
      condition: cond,
      uvi: uvi,
      thermalIcon: getThermalIcon(Math.round(feel))
    };
  }

  reverseGeocode(lat, lon) {
    try {
      const url = `${this.baseUrl}/locations/v1/cities/geoposition/search?apikey=${this.apiKey}&q=${lat},${lon}`;
      const data = JSON.parse(UrlFetchApp.fetch(url).getContentText());
      if (data) return `${data.LocalizedName}, ${data.Country.ID}`;
    } catch (e) { console.error("AccuWeather Geocode failed", e); }
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }
}

class MockWeatherProvider extends BaseWeatherProvider {
  constructor() {
    super();
  }

  fetch(loc) {
    const now = Math.floor(Date.now() / 1000);
    const today = new Date(now * 1000);
    today.setHours(0, 0, 0, 0);
    const todayStart = Math.floor(today.getTime() / 1000);

    return { 
      current: { 
        main: { temp: 20, feels_like: 19, humidity: 60 }, 
        coord: { lat: 40.41, lon: -3.70 }, 
        name: "Mock City", 
        sys: { sunrise: todayStart + (6 * 3600), sunset: todayStart + (20 * 3600) }, // Mock sunrise 6am, sunset 8pm
        weather: [{ main: "Clouds" }], 
        dt: now, 
        uvi: 5, 
        wind: { speed: 5 } 
      }, 
      forecast: { 
        list: [
          // Day 0 (Today) - 3-hour blocks
          { dt: todayStart + (9 * 3600), main: { temp: 22, feels_like: 21, humidity: 55 }, weather: [{ main: "Clear" }], pop: 0, wind: { speed: 6 } },
          { dt: todayStart + (12 * 3600), main: { temp: 25, feels_like: 24, humidity: 50 }, weather: [{ main: "Clear" }], pop: 0, wind: { speed: 7 } },
          { dt: todayStart + (15 * 3600), main: { temp: 23, feels_like: 22, humidity: 58 }, weather: [{ main: "Clouds" }], pop: 0.1, wind: { speed: 4 } },
          { dt: todayStart + (18 * 3600), main: { temp: 18, feels_like: 17, humidity: 70 }, weather: [{ main: "Clouds" }], pop: 0.2, wind: { speed: 3 } },
          { dt: todayStart + (21 * 3600), main: { temp: 15, feels_like: 14, humidity: 75 }, weather: [{ main: "Clear" }], pop: 0, wind: { speed: 2 } },
          
          // Day 1 (Tomorrow)
          { dt: todayStart + (24 * 3600) + (3 * 3600), main: { temp: 10, feels_like: 8, humidity: 90 }, weather: [{ main: "Rain" }], pop: 0.9, wind: { speed: 15 } },
          { dt: todayStart + (24 * 3600) + (6 * 3600), main: { temp: 12, feels_like: 10, humidity: 85 }, weather: [{ main: "Rain" }], pop: 0.8, wind: { speed: 12 } },
          { dt: todayStart + (24 * 3600) + (9 * 3600), main: { temp: 14, feels_like: 12, humidity: 80 }, weather: [{ main: "Rain" }], pop: 0.7, wind: { speed: 10 } },
          { dt: todayStart + (24 * 3600) + (12 * 3600), main: { temp: 16, feels_like: 15, humidity: 75 }, weather: [{ main: "Clouds" }], pop: 0.5, wind: { speed: 8 } },
          { dt: todayStart + (24 * 3600) + (15 * 3600), main: { temp: 18, feels_like: 17, humidity: 70 }, weather: [{ main: "Clear" }], pop: 0.3, wind: { speed: 6 } },

          // Day 2 (Day After Tomorrow)
          { dt: todayStart + (48 * 3600) + (6 * 3600), main: { temp: 5, feels_like: 2, humidity: 95 }, weather: [{ main: "Snow" }], pop: 1.0, wind: { speed: 20 } },
          { dt: todayStart + (48 * 3600) + (12 * 3600), main: { temp: 8, feels_like: 5, humidity: 90 }, weather: [{ main: "Snow" }], pop: 0.9, wind: { speed: 18 } },
          { dt: todayStart + (48 * 3600) + (18 * 3600), main: { temp: 3, feels_like: 0, humidity: 80 }, weather: [{ main: "Clear" }], pop: 0.2, wind: { speed: 10 } }
        ], 
        city: { timezone: 0, sunrise: todayStart + (6 * 3600), sunset: todayStart + (20 * 3600) } 
      } 
    }; 
  }

  normalize(data) {
    const { current, forecast } = data;
    const list = forecast.list || [];
    const tzOffset = forecast.city?.timezone || 0;

    const getLocalDate = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    };
    const getTime = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return String(d.getUTCHours()).padStart(2, '0') + ":" + String(d.getUTCMinutes()).padStart(2, '0');
    };

    const dateList = [0, 1, 2, 3].map(offset => getLocalDate(current.dt + offset * 86400));

    const days = dateList.map((dateStr, idx) => {
      const blocks = list.filter(item => getLocalDate(item.dt) === dateStr);
      
      const peak = blocks.length > 0 ? blocks.reduce((prev, curr) => (prev.main.temp > curr.main.temp) ? prev : curr) : current;
      const cold = blocks.length > 0 ? blocks.reduce((prev, curr) => (prev.main.temp < curr.main.temp) ? prev : curr) : current;
      const start = blocks.length > 0 ? blocks[0] : current;

      // Standardize filtering against current time for mock data as well
      const nowSecs = Math.floor(Date.now() / 1000);
      const hourlySource = (idx === 0) ? list.filter(b => b.dt > nowSecs).sort((a, b) => a.dt - b.dt) : blocks;
      
      const hourly = hourlySource.slice(0, 4).map(b => ({
        slot: this.formatSlot(b),
        time: getTime(b.dt),
        dt: b.dt,
        delta: Math.max(1, Math.round((b.dt - nowSecs) / 3600))
      }));

      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        peak: this.formatSlot(peak),
        peakTime: blocks.length > 0 ? getTime(peak.dt) : "Now",
        cold: this.formatSlot(cold),
        coldTime: blocks.length > 0 ? getTime(cold.dt) : "Now",
        start: this.formatSlot(start),
        startTime: blocks.length > 0 ? getTime(start.dt) : "Now",
        hourly: hourly
      };
    });

    const sunset = current.sys?.sunset || 0;
    const sunrise = current.sys?.sunrise || 0;
    const daylightSecs = sunset - sunrise;
    
    return {
      location: current.name || "Mock City",
      cityId: 9999, 
      sunset: getTime(sunset),
      sunrise: getTime(sunrise),
      sunriseRaw: sunrise,
      sunsetRaw: sunset,
      dt: current.dt,
      daylight: `${Math.floor(daylightSecs / 3600)}h ${Math.floor((daylightSecs % 3600) / 60)}m`,
      lastUpdated: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      lastUpdatedRaw: Date.now(),
      days: days,
      current: this.formatSlot(current, true)
    };
  }

  formatSlot(match, isRealTime = false) {
    // Defensive Default Object to prevent "undefined" errors
    const defaultSlot = {
      main: { temp: 0, feels_like: 0, humidity: 0 },
      wind: { speed: 0, gust: 0 },
      weather: [{ main: "Stable" }],
      pop: 0,
      uvi: 0
    };
    const data = match || defaultSlot;
    
    const feel = Math.round(data.main.feels_like);
    const speed = Math.round((data.wind?.speed || 0) * 3.6);
    const gust = data.wind?.gust ? Math.round(data.wind.gust * 3.6) : null;
    
    return {
      temp: Math.round(data.main.temp), // Store as number for logic
      feel: feel + "°C",
      wind: speed,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((data.pop || 0) * 100),
      uvi: data.uvi || 0,
      humidity: data.main.humidity,
      condition: data.weather[0]?.main || "Stable",
      thermalIcon: getThermalIcon(feel)
    };
  }

  reverseGeocode(lat, lon) { return "Mock City, MC"; }
}

/**
 * WEATHER INTERACTOR
 * Acts as a Factory and Manager for weather providers.
 */
const WeatherInteractor = {
  getProvider(mode) {
    if (mode === 'mock') return new MockWeatherProvider();
    // For now, check if an AccuWeather key exists to prioritize it, otherwise fallback to OWM
    const accuKey = PropertiesService.getScriptProperties().getProperty("ACCUWEATHER_KEY");
    return accuKey ? new AccuWeatherProvider() : new OpenWeatherMapProvider();
  },

  getWeatherData(location, forceRefresh = false, weatherMode = 'live') {
    const provider = this.getProvider(weatherMode);
    const locKey = location || "Ciudad Real, ES";
    const cacheKey = CONFIG.WEATHER.CACHE_VERSION + locKey;
    const cache = CacheService.getScriptCache();
    
    if (!forceRefresh && weatherMode !== 'mock') {
      const cached = cache.get(cacheKey);
      if (cached) return JSON.parse(cached);
    }

    try {
      const rawData = provider.fetch(locKey);
      const normalizedData = provider.normalize(rawData);
      
      if (weatherMode !== 'mock') {
        cache.put(cacheKey, JSON.stringify(normalizedData), CONFIG.WEATHER.CACHE_TTL);
      }
      return normalizedData;
    } catch (e) {
      throw e;
    }
  },

  reverseGeocode(lat, lon) {
    // Geocoding defaults to OWM unless explicit mock is needed
    return new OpenWeatherMapProvider().reverseGeocode(lat, lon);
  }
};

/**
 * LEGACY WRAPPER for UI calls
 */
function reverseGeocode(lat, lon) {
  return WeatherInteractor.reverseGeocode(lat, lon);
}

/**
 * HELPER: Returns rain icons, colors, and descriptors to ensure UI consistency.
 */
function getRainNarrative(rainProb) {
  const r = parseInt(rainProb) || 0;
  if (r >= 70) return { icon: "⛈️", desc: "Storms/Torrents", color: "#ff7675" };
  if (r >= 40) return { icon: "🌧️", desc: "Very Rainy", color: "#ff7675" };
  if (r > 15) return { icon: "☁️", desc: "Rainy", color: "#3498db" };
  return { icon: null, desc: "", color: "#eee" };
}

/**
 * HELPER: Returns UV risk levels, icons, and narrative strings.
 */
function getUVNarrative(uvi) {
  const val = parseInt(uvi) || 0;
  const risk = val >= 11 ? "extreme" : (val >= 8 ? "very high" : (val >= 6 ? "high" : (val >= 3 ? "moderate" : "low")));
  const icon = val >= 6 ? "⚠️ ☀️" : "☀️";
  const color = val >= 8 ? "#ff4d4d" : (val >= 6 ? "#e67e22" : (val >= 3 ? "#f1c40f" : "#4ade80"));
  const spf = val >= 11 ? "50+" : (val >= 8 ? "50" : (val >= 6 ? "30-50" : "30"));
  const line = val >= 3 ? `, with <b>${risk} UV exposure</b> ${icon}` : "";
  
  return { val, risk, icon, color, spf, line };
}

/**
 * HELPER: Checks for humidity-related hazards like Heat Stroke or Condensation.
 */
function getHumidityHazards(temp, humidity, isDropping) {
  const hazards = [];
  const h = parseInt(humidity) || 0;
  const t = parseInt(temp) || 0;

  if (t >= 30 && h >= 60) {
    const msg = h >= 70 
      ? "High humidity prevents sweat from evaporating. Extreme heat stroke risk. Reduce intensity and find shade."
      : "High humidity and heat detected. Sweat evaporation is less efficient. Monitor hydration closely.";
    hazards.push({ title: "🌡️ HEAT STROKE RISK", text: msg, type: "warning" });
  }

  if (h > 85 && (isDropping || t < 15)) {
    hazards.push({ title: "💧 CONDENSATION WARNING", text: "High humidity + dropping temperatures. Significant tent condensation likely. Keep down gear away from walls.", type: "weather" });
  }
  return hazards;
}

function getAdvice(weatherObj, duration, targetTemp, weatherMode, activity, dogComing, tempUsedText, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate = "0") {
  var adv = [];
  var statusEmoji = "🟢"; 
  var statusMsg = "CONDITIONS LOOK GOOD";
  var act = activity.toLowerCase();
  const startIdx = parseInt(startDate) || 0;

  // Sunset proximity check
  const currentTime = (weatherObj && weatherObj.dt) ? weatherObj.dt : (Date.now() / 1000);
  const sunsetTime = (weatherObj && weatherObj.sunsetRaw) ? weatherObj.sunsetRaw : 0;
  const sunriseTime = (weatherObj && weatherObj.sunriseRaw) ? weatherObj.sunriseRaw : 0;
  const hoursToSunset = (sunsetTime - currentTime) / 3600;
  const minsToSunset = Math.round(hoursToSunset * 60);
  const currentCondition = (weatherObj && weatherObj.current) ? weatherObj.current.condition.toLowerCase() : "stable";
  const sunsetThreshold = (currentCondition.includes('cloud') || currentCondition.includes('overcast')) ? 120 : 90; // 2 hours for cloudy, 1.5 hours for clear
  const isNearSunset = startIdx === 0 && duration !== 'overnight' && minsToSunset > 0 && minsToSunset < sunsetThreshold;
  const isNight = startIdx === 0 && (currentTime > sunsetTime || currentTime < sunriseTime);

  let check = {};
  if (weatherObj) {
    const mDay1 = weatherObj.days[startIdx];
    if (mDay1) {
    if (duration === 'quick') {
      const slot = (startIdx === 0) ? weatherObj.current : mDay1.start;
      check.temp = parseInt(slot.temp);
      check.feel = parseInt(slot.feel);
      check.wind = parseInt(slot.wind);
      check.rain = parseInt(slot.rain);
      check.humidity = parseInt(slot.humidity);
      check.uvi = slot.uvi || 0;
      check.label = (startIdx === 0 ? "Current " : "Start ") + mDay1.dateLabel;
      check.condition = slot.condition;
    } else if (duration === 'overnight') {
      check.temp = parseInt(mDay1.cold.temp);
      check.feel = parseInt(mDay1.cold.feel);
      check.wind = parseInt(mDay1.peak.wind);
      check.rain = parseInt(mDay1.peak.rain);
      check.humidity = parseInt(mDay1.cold.humidity);
      check.uvi = mDay1.peak.uvi || 0;
      check.label = "Minimum " + mDay1.dateLabel;
      check.condition = mDay1.cold.condition;
    } else {
      check.temp = parseInt(mDay1.peak.temp);
      check.feel = parseInt(mDay1.peak.feel);
      check.wind = parseInt(mDay1.peak.wind);
      check.rain = parseInt(mDay1.peak.rain);
      check.humidity = parseInt(mDay1.peak.humidity);
      check.uvi = mDay1.peak.uvi || 0;
      check.label = "Peak " + mDay1.dateLabel;
      check.condition = mDay1.peak.condition;
    }
      check.source = "Live Weather mode";
    } else {
      check.temp = NaN;
      check.feel = NaN;
      check.wind = NaN;
      check.rain = NaN;
      check.humidity = NaN;
      check.source = "Weather Service Failure";
      check.label = "Data Unavailable";
    }
  } else if (!weatherObj && weatherMode !== 'manual') {
      check.temp = NaN;
      check.feel = NaN;
      check.wind = NaN;
      check.rain = NaN;
      check.humidity = NaN;
      check.source = "Weather Service Failure";
      check.label = "Data Unavailable";
  } else {
    let mTemp = parseInt(targetTemp);
    check.temp = mTemp;
    check.feel = mTemp;
    check.wind = 0; 
    check.rain = 0;
      check.uvi = 0;
    check.source = "Manual mode";
    check.condition = "Stable";
    // Sync manual label with duration for better briefing clarity
    if (duration === 'quick') check.label = "Current Temp";
    else if (duration === 'day') check.label = "Peak Temp";
    else check.label = "Minimum Temperature";
  }

  const isHighIntensity = (act.includes("running") || act.includes("cycling"));

  const uv = getUVNarrative(check.uvi);
  const conditionLower = (check.condition || "stable").toLowerCase();
  const isLowVisibility = conditionLower.includes("fog") || conditionLower.includes("mist") || conditionLower.includes("haze");
  const isSunny = conditionLower.includes("clear") || conditionLower.includes("sun");

  const scoreData = calculateMissionScore({
    isHighIntensity, weatherObj, duration, startDate,
    statusEmoji: "🟢", check, isSunny, isNight, isNearSunset, hasHeadlamp, isLowVisibility
  });
  const { missionScore, scoreExplanation, scoreColor, maxWeatherSeverity } = scoreData;
  const scoreAlertIcon = missionScore < 40 ? "⚠️ " : "";
  const scorePulseClass = missionScore < 40 ? "vis-alert-pulse" : "";

  // Unified Briefing Color logic based on detected severity
  const briefingColor = maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green");
  statusEmoji = maxWeatherSeverity === 2 ? "🔴" : (maxWeatherSeverity === 1 ? "🟡" : "🟢");

  const intensityIcon = act.includes("running") ? "🏃" : (act.includes("cycling") ? "🚴" : "🥾");
  const durationTxt = duration === 'quick' ? 'Quick Out' : (duration === 'day' ? 'Full Day' : 'Overnight');
  const durLabel = duration === 'quick' ? 'quick out (2-3h)' : durationTxt.toLowerCase();
  const isStaticDog = (act.includes("cycling") && dogComing);
  const windIcon = "💨";
  const sleepTxt = (duration === 'overnight') ? ` and a <b>${sleepMode} sleep system</b>` : "";

  // --- QUICK ADVICE LOGIC ---
  let quickAdvice = "Conditions look stable for a standard gear selection.";
  let qaColor = "inherit";

  if (check.feel < 10) {
    quickAdvice = "It will be ❄️ <b>cold overall</b>, so pack some extra clothing layers.";
    qaColor = "#3498db"; // Cold Blue
  } else if (check.temp > 30) {
    quickAdvice = `It will be 🔥 <b>very hot (${check.temp}°C)</b>; prioritize hydration and heat management.`;
    qaColor = "#e67e22"; // Heat Orange
  } else if (check.rain > 70) {
    quickAdvice = `It will be ⛈️ <b>very wet (${check.rain}%)</b>; heavy rain expected, ensure full waterproofs.`;
    qaColor = "#e74c3c"; // Alert Red
  } else if (check.rain > 40) {
    quickAdvice = `It will be 🌧️ <b>rainy (${check.rain}%)</b>; consistent rain likely, waterproof shell required.`;
    qaColor = "#3498db"; // Rain Blue
  } else if (isSunny && check.temp > 25) {
    quickAdvice = `It will be ☀️ <b>very sunny (${check.temp}°C)</b>; sun protection and extra water are essential.`;
    qaColor = "#f1c40f"; // Sun Yellow
  } else if (isSunny) {
    quickAdvice = `It will be 🌤️ <b>sunny (${check.temp}°C)</b>; standard light gear with sun protection.`;
    qaColor = "#f1c40f";
  } else if (check.rain > 15) {
    quickAdvice = `It will be 🌦️ <b>showers possible (${check.rain}%)</b>; keep a light shell accessible.`;
    qaColor = "#3498db"; // Rain Blue
  }

  // Use the actual Feel temp if available, otherwise the raw temp
  const actualT = !isNaN(check.temp) ? check.temp : "--";
  const feelT = !isNaN(check.feel) ? check.feel : actualT;
  
  const feelHighlight = Math.abs(actualT - feelT) > 5 ? 'style="color: #ff7675; font-weight: bold;"' : '';
  const tempDisplay = (Math.abs(actualT - feelT) > 1) 
    ? `<b>${actualT}°C</b> (<span ${feelHighlight}>feels like <b>${feelT}°C</b></span>)` 
    : `<b>${feelT}°C</b>`;

  // Qualitative descriptors for narrative
  // Use current feels-like specifically for the narrative descriptors
  const feelNow = (weatherObj && weatherObj.current) ? parseInt(weatherObj.current.feel) : (check.feel || 0);
  const windNow = (weatherObj && weatherObj.current) ? parseInt(weatherObj.current.wind) : (check.wind || 0);
  
  let hotness = "mild";
  if (feelNow >= 34) hotness = "very hot";
  else if (feelNow >= 27) hotness = "hot";
  else if (feelNow >= 22) hotness = "warm";
  else if (feelNow >= 15) hotness = "pleasant";
  else if (feelNow >= 5) hotness = "chilly";
  else hotness = "freezing";

  let windiness = "calm";
  if (windNow >= 30) windiness = "extremely windy";
  else if (windNow >= 18) windiness = "windy";
  else if (windNow >= 8) windiness = "breezy";
  else windiness = "calm";

  const dogColdLimit = 11; // Standard threshold for small breeds

  // --- 2. THE "CHILLY" ZONE (10°C Threshold) ---
  if (check.temp <= 11 && check.temp >= 7) {
    adv.push(wrapAdv(`It's ${check.temp}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING'));
    if (isStaticDog && check.temp <= dogColdLimit) {
      adv.push(wrapAdv(`${dogColdLimit}°C is the thermal limit for your dog's coat type. Ensure she has a wind-blocker/blanket.`, "dog", "🐾 DOG CARE"));
    }
  }

  // --- 3. EXTREME HEAT LOGIC (Hot city Style) ---
  if (uv.val >= 3) {
    adv.push(wrapAdv(`Actual UV Index is ${uv.val} (${uv.risk.toUpperCase()}). Sun protection essential: Apply SPF ${uv.spf}.`, "warning", "☀️ UV RADIATION ALERT"));
  } else if (check.temp > 25) {
    adv.push(wrapAdv("High UV radiation likely. Apply SPF 30+ and wear a wide-brimmed hat or sun hoodie.", "warning", "☀️ UV INDEX ALERT"));
  }

  // --- PEAK HYDRATION ALERT: High UV + High Temp during Peak window ---
  if (weatherObj && weatherObj.peak) {
    const peakTemp = parseInt(weatherObj.peak.temp);
    const peakUv = getUVNarrative(weatherObj.peak.uvi);
    if (peakTemp >= 28 && peakUv.val >= 7) {
      adv.push(wrapAdv(`Peak conditions (${peakTemp}°C, UV ${peakUv.val}) will trigger extreme sweat rates. Increase intake to ~750ml-1L per hour during the afternoon peak.`, "nutrition", "💧 PEAK HYDRATION"));
    }
  }

  // Humidity Hazards (Heat Stroke & Condensation)
  const isDropping = (weatherObj && weatherObj.current && weatherObj.cold) ? (parseInt(weatherObj.current.temp) > parseInt(weatherObj.cold.temp)) : false;
  const humidityHazards = getHumidityHazards(check.temp, check.humidity, isDropping);
  humidityHazards.forEach(h => adv.push(wrapAdv(h.text, h.type, h.title)));

  // --- STALE DATA WARNING (Data > 2 hours old) ---
  if (weatherObj && weatherObj.lastUpdatedRaw) {
    const dataAgeMins = (Date.now() - weatherObj.lastUpdatedRaw) / (1000 * 60);
    if (dataAgeMins > 120) {
      const ageHrs = (dataAgeMins / 60).toFixed(1);
      adv.push(wrapAdv(`Forecast data is ${ageHrs}h old. Weather in dynamic environments can shift rapidly; refresh for maximum precision.`, "warning", "🔄 STALE DATA ALERT"));
    }
  }

  if (check.temp > 30) {
    if (check.temp > 35) {
      adv.push(wrapAdv("Avoid activity between 14:00 and 18:00 to prevent thermal stress.", "warning", "🔥 EXTREME HEAT"));
      adv.push(wrapAdv("High salt loss in dry heat. Water alone is insufficient.", "nutrition", "🧂 ELECTROLYTES"));
    }

    if (dogComing) {        
      adv.push(wrapAdv("Asphalt is likely >45°C. Do the '7-second hand test'.", "dog", "🐾 PAW SAFETY"));
      if (check.temp > 33) adv.push(wrapAdv("Wet her fur to assist evaporative cooling.", "dog", "🌡️ DOG COOLING"));
    }
  }

  if (check.temp > 30) {
    adv.push(wrapAdv("Difficulty is 'Heat Challenged'. Use ultra-breathable, light-colored fabrics (sun hoodies) and consider a wet neck-gaiter to lower core temperature via evaporation.", "clothing", "👕 HEAT MANAGEMENT"));
  }

  // --- 4. COLD & RAIN ---
  if (check.feel < 7) {
      adv.push(wrapAdv(`RealFeel is ${check.feel}°C. Your body burns ~20% more fuel to stay warm.`, 'warning', '🧊 COLD ALERT'));

      if (dogComing) {
          let dogColdNote = "";
          if (isStaticDog) {
              dogColdNote = `At ${check.feel}°C, a static small breed dog is at high risk. Use a **thermal coat + insulated base**.`;
          } else {
              dogColdNote = `Even while active, your dog needs protection below ${dogColdLimit}°C. Keep dry to prevent hypothermia.`;
          }
          adv.push(wrapAdv(dogColdNote, "dog", "🐾 DOG THERMAL CARE"));
      }
  }

  // --- 5. WIND & AERODYNAMICS ---
  const windSpeed = check.wind;
  const isCold = check.feel < 12;

  if (windSpeed > 10) {
    if (isCold) adv.push(wrapAdv(`${windSpeed} km/h winds. High-collar shell recommended.`, "weather", "💨 WIND CHILL"));
    if (dogComing) {
      if (isStaticDog) adv.push(wrapAdv("Close trailer mesh to stop the 'wind-tunnel' effect.", "dog", "🐾 DOG WIND-BLOCK"));
      else if (isCold) adv.push(wrapAdv("Small dogs need a wind-proof layer today.", "dog", "🐾 DOG COAT"));
    }
    if (act.includes("cycling") && windSpeed > 20) adv.push(wrapAdv("Heavy headwind detected. Adjust energy intake +15%.", "nutrition", "🚲 DRAG ALERT"));
  }

  // --- 6. ACCESSORIES & PROTECTIONS ---
  if (isSunny && !isNight) {
      adv.push(wrapAdv("High solar intensity. Protect your eyes from UV glare.", "info", "🕶️ SUNGLASSES"));
  }

  if (conditionLower.includes("clear") && !isNight) {
    adv.push(wrapAdv("Intense direct sunlight forecast. A breathable sun hoodie or wide-brimmed hat is highly recommended to manage radiant heat gain.", "clothing", "🧢 SOLAR PROTECTION"));
  }

  if (!conditionLower.includes("rain") && (conditionLower.includes("cloud") || conditionLower.includes("overcast"))) {
    adv.push(wrapAdv("Overcast skies can feel deceptively cool due to the lack of direct sun. A light windshell or gilet is recommended for breaks even if no rain is expected.", "clothing", "☁️ OVERCAST TIP"));
  }

  if (check.feel < 10) {
      if (check.feel < 4) {
          adv.push(wrapAdv("Fleece-lined neck seal is critical.", "clothing", "🧣 THERMAL BUFF"));
          adv.push(wrapAdv("15% heat retention boost.", "clothing", "🧶 BEANIE"));
      } else {
          adv.push(wrapAdv("Blocks the chill without overheating.", "clothing", "🧣 LIGHT BUFF"));
      }
  }

  if (windSpeed > 40) {
    adv.push(wrapAdv("Winds >40 km/h. High risk for trailers. Consider postponing.", "warning", "⚠️ GALE WARNING"));
  }

  // Add a rain specific check if your weather data supports it
  if (check.label.toLowerCase().includes("rain")) {
      adv.push(wrapAdv("Wet fur loses 90% insulation. Dry 🐾 immediately after.", "dog", "🌧️ WET DOG"));
  }

  if (check.wind > 30) {
    adv.push(wrapAdv("Crosswinds in open plains can be dangerous for loaded bikes.", "warning", "🚩 HIGH WINDS"));
  }
  
  if (check.rain > 40) {
    adv.push(wrapAdv(`${check.rain}% chance. Flash storms possible.`, "weather", "🌧️ RAIN ALERT"));
  }

  // --- HYPOTHERMIA RISK logic ---
  if (missionScore < 40 && (check.feel < 10 || check.rain > 30)) {
    adv.push(wrapAdv("Critical risk of hypothermia due to low safety margin in cold/wet conditions. Prioritize staying dry and keeping your core warm.", "warning", "🌡️ HYPOTHERMIA RISK"));
  }

  if (isLowVisibility) {
    adv.push(wrapAdv("Low visibility detected. Use a headlamp even during the day and wear high-visibility gear.", "warning", "🌫️ VISIBILITY ALERT"));
  }

  if (duration === 'quick' && startIdx === 0 && isNight && check.feel < 5) {
    adv.push(wrapAdv("Night mission in cold weather. Batteries drain faster. Carry spares and keep electronics close to your body.", "warning", "🔋 BATTERY MANAGEMENT"));
  }

  if (duration === 'quick' && startIdx === 0 && isNight) {
    adv.push(wrapAdv("Mission starting after dark. Technical navigation is significantly more difficult; verify your GPS tracks and prioritize high-lumen output.", "warning", "🔦 NIGHT NAVIGATION"));
  }

  // --- MOSQUITO NET LOGIC ---
  const now = new Date();
  const month = now.getMonth();
  const isBugSeason = (month >= 3 && month <= 8);
  if (isBugSeason) {
    adv.push(wrapAdv("It's bug season. Pack your head net for stops near water.", "info", "🦟 MOSQUITO NET"));
  }

  // --- BACKPACK LOGIC (Night/Min Temp) ---
  const minFeel = check.feel;
  if (minFeel > 15) {
    adv.push(wrapAdv("Light 25-30L is sufficient for these temps.", "clothing", "🎒 PACK SELECTION"));
  } else {
    adv.push(wrapAdv("Large 40L needed for extra insulation/layers.", "clothing", "🎒 PACK SELECTION"));
  }


  let briefingLines = [];

  // 1. MISSION PLAN & CREW
  const capitalizedDurLabel = durLabel.charAt(0).toUpperCase() + durLabel.slice(1);
  const missionStartDayInfo = getMissionDayLabel(startIdx);
  let planSection = `<b>📋 MISSION PLAN</b><br>` +
    `&nbsp;&nbsp;&nbsp;┣ ${missionStartDayInfo.icon} <b>Start:</b> ${missionStartDayInfo.name}<br>` +
    `&nbsp;&nbsp;&nbsp;┣ ${intensityIcon} <b>${act.charAt(0).toUpperCase() + act.slice(1)}</b> (${capitalizedDurLabel})<br>` +
    `&nbsp;&nbsp;&nbsp;┗ 👥 <b>Crew:</b> 👤 <b>${userWeight}kg</b>` + (dogComing ? ` + 🐾 <b>${dogWeight}kg</b> dog` : "");
  briefingLines.push(planSection);

  // 2. CONDITIONS Section
  const modeLabel = weatherObj ? (weatherMode === 'mock' ? "🧪 Mock Forecast" : "📡 Live Forecast") : "🛠️ Manual Mode";

  let weatherSection = `<b>🌤️ CONDITIONS</b> (${modeLabel})`;
  if (weatherObj) {
    const mDay1 = weatherObj.days[startIdx];
    const mDay2 = weatherObj.days[startIdx + 1];
    
    const startSlot = (startIdx === 0) ? weatherObj.current : mDay1.start;
    const startEmoji = getEmoji(startSlot.condition, (startIdx === 0 ? isNight : false));
    const missionDay1Info = getMissionDayLabel(startIdx);
    const startLabel = (startIdx === 0) ? "Now" : missionDay1Info.name;
    const startIcon = (startIdx === 0) ? "🕒" : missionDay1Info.icon;
    const nTemp = parseInt(startSlot.temp);
    const nFeel = parseInt(startSlot.feel);
    const nWind = parseInt(startSlot.wind);
    const nGust = startSlot.gust ? parseInt(startSlot.gust) : 0;
    const nRain = parseInt(startSlot.rain);
    let hasSignificantWeatherEvent = false; // Flag to track if any non-stable event occurs
    
    const subIconStyle = 'font-size: 0.85em; vertical-align: middle;';

    const nSev = getWeatherSeverity(startSlot, isHighIntensity);
    if (nSev.severity > 0) hasSignificantWeatherEvent = true;
    
    const nColor = nSev.severity > 0 ? `color: ${nSev.color};` : "";
    const nWarn = nSev.severity > 0 ? `<span style="${subIconStyle}">⚠️ </span>` : "";
    const nWarnReason = nSev.severity > 0 ? nSev.reason : "";

    let tempIcon = "";

    const nStyle = nColor ? `style="${nColor}"` : "";
    const nRainIcon = getRainIcon(nRain, startSlot.condition);
    const nWindStyle = `style="color: ${getStatColor(nWind, 'wind')}"`;
    const nGustHtml = (nGust && (nGust > nWind + 12 || nGust >= 40)) ? ` <span title="Gusts up to ${nGust} km/h" style="cursor:help; font-size:0.85em; opacity:0.8; color:${getStatColor(nGust, 'wind')}">🚩 (${nGust})</span>` : '';
    const nRainStyle = `style="color: ${getStatColor(nRain, 'rain')}"`;
    const nHumStyle = `style="color: ${getStatColor(startSlot.humidity, 'hum')}"`;

    // Start Narrative
    const startRain = getRainNarrative(nRain);
    const startRainText = startRain.desc ? ` (<span style="color:${startRain.color}"><b>${nRain}%</b></span> - <i>${startRain.desc}</i>)` : "";
    const finalStartEmoji = startRain.icon || startEmoji;

    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ <span ${nStyle}>${startIcon} <b>${startLabel}:</b> <b>${startSlot.temp}</b> ${nWarn}${tempIcon}${nWarnReason}${nWarnReason.trim() ? '' : ` (<b>${finalStartEmoji} ${startSlot.condition}</b>)${startRainText}`}</span>`;
    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┃ &nbsp;&nbsp;&nbsp;&nbsp;┗ ${windIcon} <span ${nWindStyle}>${nWind}</span>${nGustHtml} | ${nRainIcon} <span ${nRainStyle}>${nRain}%</span> | 💧 <span ${nHumStyle}>${startSlot.humidity}</span>`;
    
    // Peak Narrative
    const pRain = parseInt(mDay1.peak.rain);
    const pRainNar = getRainNarrative(pRain);
    const pRainText = pRainNar.desc ? ` (<span style="color:${pRainNar.color}"><b>${pRain}%</b></span> - <i>${pRainNar.desc}</i>)` : "";
    const peakIcon = pRainNar.icon || (parseInt(mDay1.peak.temp) > 28 ? "☀️🔴" : "☀️");

    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ${peakIcon} 📈 <b>Peak:</b> <b>${mDay1.peak.temp}</b> (at ${mDay1.peakTime})${pRainText}`;

    if (duration === 'overnight' && mDay2) {
      const tomColdCond = mDay2.cold.condition.toLowerCase();
      const tomColdEmoji = getEmoji(tomColdCond, true);
      const tmTemp = parseInt(mDay2.cold.temp);
      const tmWind = parseInt(mDay2.cold.wind);
      const tmGust = mDay2.cold.gust ? parseInt(mDay2.cold.gust) : 0;
      const tmRain = parseInt(mDay2.cold.rain);
      const tmSev = getWeatherSeverity(mDay2.cold, isHighIntensity);
      let tmColor = ""; let tmWarn = ""; let tmWarnReason = "";

      if (tmSev.severity > 0) {
        tmColor = `color: ${tmSev.color};`;
        tmWarn = `<span style="${subIconStyle}">⚠️ </span>`;
        tmWarnReason = tmSev.reason;
        hasSignificantWeatherEvent = true;
      }
      const tmStyle = tmColor ? `style="${tmColor}"` : "";
      const tmRainIcon = getRainIcon(tmRain, tomColdCond);
      const tmRainTxt = tmRain > 0 ? `${tmRain}% rain` : "no rain";

      const tomPeakCond = mDay2.peak.condition.toLowerCase();
      const tomPeakEmoji = getEmoji(tomPeakCond, false);
      const tMXTemp = parseInt(mDay2.peak.temp);
      const tMXWind = parseInt(mDay2.peak.wind);
      const tMXGust = mDay2.peak.gust ? parseInt(mDay2.peak.gust) : 0;
      const tMXRain = parseInt(mDay2.peak.rain);
      let tMXColor = ""; let tMXWarn = ""; let tMXWarnReason = "";

      const tMXSev = getWeatherSeverity(mDay2.peak, isHighIntensity);
      if (tMXSev.severity > 0) {
        tMXColor = `color: ${tMXSev.color};`;
        tMXWarn = `<span style="${subIconStyle}">⚠️ </span>`;
        tMXWarnReason = tMXSev.reason;
        hasSignificantWeatherEvent = true;
      }
      const tMXStyle = tMXColor ? `style="${tMXColor}"` : "";
      
      const missionDay2Info = getMissionDayLabel(startIdx + 1);
      const day2Icon = missionDay2Info.icon;
      const day2Name = missionDay2Info.name;

      const tmWindStyle = `style="color: ${getStatColor(tmWind, 'wind')}"`;
      const tmGustHtml = (tmGust && (tmGust > tmWind + 12 || tmGust >= 40)) ? ` <span title="Gusts up to ${tmGust} km/h" style="cursor:help; font-size:0.85em; opacity:0.8; color:${getStatColor(tmGust, 'wind')}">🚩 (${tmGust})</span>` : '';
      const tmRainStyle = `style="color: ${getStatColor(tmRain, 'rain')}"`;
      const tmHumStyle = `style="color: ${getStatColor(mDay2.cold.humidity, 'hum')}"`;

      weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ 🌙 <span ${tmStyle}>${day2Icon} <b>${day2Name} Min:</b> <b>${mDay2.cold.temp}</b> ${tmWarn}${tmWarnReason}${tmWarnReason.trim() ? '' : ` (<b>${tomColdEmoji} ${tomColdCond}</b>)`}</span>`;
      weatherSection += `<br>&nbsp;&nbsp;&nbsp;┃ &nbsp;&nbsp;&nbsp;&nbsp;┗ 💨 <span ${tmWindStyle}>${tmWind}</span>${tmGustHtml} | ${getRainIcon(tmRain, tomColdCond)} <span ${tmRainStyle}>${tmRain}%</span> | 💧 <span ${tmHumStyle}>${mDay2.cold.humidity}</span>`;

      const tMXRainStyle = `style="color: ${getStatColor(tMXRain, 'rain')}"`;
      const tMXHumStyle = `style="color: ${getStatColor(mDay2.peak.humidity, 'hum')}"`;
      const tMXGustHtml = (tMXGust && (tMXGust > tMXWind + 12 || tMXGust >= 40)) ? ` <span title="Gusts up to ${tMXGust} km/h" style="cursor:help; font-size:0.85em; opacity:0.8; color:${getStatColor(tMXGust, 'wind')}">🚩 (${tMXGust})</span>` : '';
      weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ☀️ <span ${tMXStyle}>${day2Icon} <b>${day2Name} Max:</b> <b>${mDay2.peak.temp}</b> ${tMXWarn}${tMXWarnReason}${tMXWarnReason.trim() ? '' : ` (<b>${tomPeakEmoji} ${tomPeakCond}</b>)`}</span>`;
      weatherSection += `<br>&nbsp;&nbsp;&nbsp;┃ &nbsp;&nbsp;&nbsp;&nbsp;┗ ${windIcon} <span style="color: ${getStatColor(tMXWind, 'wind')}">${tMXWind}</span>${tMXGustHtml} | ${getRainIcon(tMXRain, tomPeakCond)} <span ${tMXRainStyle}>${tMXRain}%</span> | 💧 <span ${tMXHumStyle}>${mDay2.peak.humidity}</span>`;

      const t1Peak = parseInt(mDay1.peak.temp);
      const t2Peak = parseInt(mDay2.peak.temp);
      const diff = t2Peak - t1Peak;
      if (Math.abs(diff) >= 5) {
        hasSignificantWeatherEvent = true;
        const direction = diff > 0 ? "warmer" : "colder";
        const shiftIcon = diff > 0 ? "📈" : "📉";
        weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ⚠️ <b>Temp Shift:</b> Day 2 is ${Math.abs(diff)}°C ${direction} ${shiftIcon}`;
      }

      const w1Peak = parseInt(mDay1.peak.wind);
      const w2Peak = parseInt(mDay2.peak.wind);
      const wDiff = w2Peak - w1Peak;
      if (Math.abs(wDiff) >= 15) {
        hasSignificantWeatherEvent = true;
        const wDirection = wDiff > 0 ? "stronger" : "calmer";
        const wIcon = wDiff > 0 ? "🚩" : "💨🍃";
        weatherSection += `<br>&nbsp;&nbsp;&nbsp;┗ ⚠️ <b>Wind Shift:</b> Day 2 will be ${Math.abs(wDiff)} km/h ${wDirection} ${wIcon}`;
      }
    }
    // Add the stable status ONLY if no significant weather events were detected
    if (!hasSignificantWeatherEvent) {
      weatherSection += `<br>&nbsp;&nbsp;&nbsp;┗ 🌬️ <b>Status:</b> Stable environment forecast.`;
    }
  } else {
    let manualIcon = "🌡️";
    const mTemp = parseInt(targetTemp);
    if (mTemp < 0) manualIcon = "🧊";
    else if (mTemp < 10) manualIcon = "❄️";
    else if (mTemp >= 35) manualIcon = "🥵";
    else if (mTemp >= 30) manualIcon = "🔥";
    
    const actualT = !isNaN(check.temp) ? check.temp : "--";
    const feelT = !isNaN(check.feel) ? check.feel : actualT;
    const feelHighlight = Math.abs(actualT - feelT) > 5 ? 'style="color: #ff7675; font-weight: bold;"' : '';
    const tempDisplay = (Math.abs(actualT - feelT) > 1) 
      ? `<b>${actualT}°C</b> (<span ${feelHighlight}>feels like <b>${feelT}°C</b></span>)` 
      : `<b>${feelT}°C</b>`;

    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┗ ${manualIcon} <b>Set:</b> ${tempDisplay} (${check.label}) | 💧 ${check.humidity}%`;
  }

  // 3. VISIBILITY Section (Appended to Conditions Block)
  // Show Night/Sunset alerts ONLY for Today. Show Visibility (Fog) hazards for any day.
  if (weatherObj && (isNight || isNearSunset || (isLowVisibility))) {
    let visIcon = isLowVisibility ? "🌫️" : (isNight ? "🌙" : "🌇");
    let visTitle = isLowVisibility ? "VISIBILITY HAZARD" : (isNight ? "NIGHT MISSION" : "SUNSET ALERT");
    let visColor = isNight ? "#9b59b6" : (isNearSunset ? "#f39c12" : "#a29bfe");
    let visDetail = "";

    if (isNight) visDetail = "Ambient light is zero. Use high-lumen output for technical sections.";
    else if (isNearSunset) visDetail = `Golden hour is active. Sunset in <b>${minsToSunset} mins</b>. Light will drop rapidly.`;
    else if (isLowVisibility) visDetail = "Fog/Mist reduces contrast. Keep the crew in sight and use reflective gear or active beacons.";

    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┃`;
    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┗ 👁️ <b>VISIBILITY:</b> <b class="vis-alert-pulse" style="color: ${visColor}">${visIcon} ${visTitle}</b>`;
    weatherSection += `<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;┗ <span style="color: ${visColor}; opacity: 0.9; font-style: italic;">${visDetail}</span>`;
  }
  briefingLines.push(weatherSection);

  // 4. GEAR & LOGISTICS - DYNAMIC HAZARD SCANNING
  let hazardSlot = check;
  let hazardLabel = (startIdx === 0 && duration === 'quick') ? "Now" : "Start";
  let hazardTime = (startIdx === 0 && duration === 'quick') ? (weatherObj ? weatherObj.lastUpdated : "") : (weatherObj ? weatherObj.days[startIdx].startTime : "");
  let currentMaxSev = getWeatherSeverity(check, isHighIntensity).severity;

  if (weatherObj) {
    const d1 = weatherObj.days[startIdx];
    const d2 = weatherObj.days[startIdx + 1];
    const slots = [
      { s: d1.peak, l: "Today Peak", t: d1.peakTime },
      { s: d1.cold, l: "Today Min", t: d1.coldTime }
    ];
    if (duration === 'overnight' && d2) {
      slots.push({ s: d2.cold, l: "Tomorrow Min", t: d2.coldTime });
      slots.push({ s: d2.peak, l: "Tomorrow Peak", t: d2.peakTime });
    }

    slots.forEach(item => {
      if (!item.s) return;
      const sev = getWeatherSeverity(item.s, isHighIntensity).severity;
      // Update hazard slot if this window is more dangerous, or equally dangerous but wetter
      if (sev > currentMaxSev || (sev === currentMaxSev && parseInt(item.s.rain) > (parseInt(hazardSlot.rain) || 0))) {
        currentMaxSev = sev;
        hazardSlot = item.s;
        hazardLabel = item.l;
        hazardTime = item.t;
      }
    });
  }

  const finalAdvice = generateQuickAdvice(hazardSlot, (hazardSlot.condition || "").toLowerCase().includes("sun"));
  const hazardReport = currentMaxSev > 0 ? `<br>&nbsp;&nbsp;&nbsp;⚠️ <b>Hazard Window:</b> ${hazardLabel} (${hazardTime})` : "";

  const gearSection = `<b>🛡️ GEAR & LOGISTICS</b><br>` +
    `&nbsp;&nbsp;&nbsp;┣ 🚀 <b>Setup:</b> <b>${gearRange}</b>${sleepTxt}${hazardReport}` +
    `<br>&nbsp;&nbsp;&nbsp;┗ <span style="color:${finalAdvice.color}">${finalAdvice.text}</span>`;
  
  briefingLines.push(gearSection);

  const footerDiv = `<div style="margin-top:10px; opacity:0.6; font-size:0.85em; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 8px;">` +
    `<i>Gear and hydration below are dynamically calculated for this mission.</i></div>`;

  const missionBriefing = briefingLines.join("<br><br>") + "<br>" + footerDiv;
  const finalBriefingColor = maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green");
  const briefingTitle = `<div class="briefing-header"><span>📋 SITUATION REPORT</span><span class="mission-score-badge ${scorePulseClass}" onclick="toggleScoreTooltip(event, this)" style="border-color: ${scoreColor}; color: ${scoreColor}; margin-left: auto;">${scoreAlertIcon}🛡️ <b>Mission Score: ${missionScore}/100</b><div class="score-tooltip">${scoreExplanation}</div></span></div>`;

  // Add the Tip at the end of the advice container
  adv.push(wrapAdv(getRandomULTip().replace('🚀 **UL TIP**: ', ''), 'tip', '🚀 ROCKET TIP'));

  return {
    status: "", // Content integrated into briefing
    briefing: wrapAdv(missionBriefing, `briefing briefing-${finalBriefingColor}`, briefingTitle),
    advice: `<div class="advice-container">${adv.join("")}</div>`
  };
}

/**
 * HELPER: Extracts the relevant weather slot based on mission duration.
 */
function getActiveWeatherSlot(weatherObj, duration, startIdx, targetTemp) {
  const check = { source: "Manual mode", label: "Data Unavailable", condition: "Stable", temp: NaN, humidity: 0 };
  
  if (!weatherObj) {
    const mTemp = parseInt(targetTemp);
    check.temp = mTemp; check.feel = mTemp;
    check.label = duration === 'quick' ? "Current Temp" : (duration === 'day' ? "Peak Temp" : "Min Temp");
    return check;
  }

  const mDay = weatherObj.days[startIdx];
  if (!mDay) return check;

  let slot;
  if (duration === 'quick') {
    slot = (startIdx === 0) ? weatherObj.current : mDay.start;
    check.label = (startIdx === 0 ? "Now" : "Start");
  } else if (duration === 'overnight') {
    slot = mDay.cold;
    check.label = "Minimum";
  } else {
    slot = mDay.peak;
    check.label = "Peak";
  }

  check.temp = parseInt(slot.temp);
  check.feel = parseInt(slot.feel);
  check.wind = parseInt(slot.wind);
  check.rain = parseInt(slot.rain);
  check.humidity = parseInt(slot.humidity);
  check.uvi = slot.uvi || 0;
  check.condition = slot.condition;
  check.source = "Live Forecast";
  
  return check;
}

/**
 * HELPER: Colors for briefing stats.
 */
function getStatColor(val, type) {
  const v = parseInt(val);
  if (type === 'wind') return v < 15 ? '#4ade80' : (v < 30 ? '#f1c40f' : '#ff7675');
  if (type === 'rain') return v === 0 ? '#4ade80' : (v < 40 ? '#3498db' : '#ff7675');
  if (type === 'hum') return (v >= 30 && v <= 65) ? '#4ade80' : '#f1c40f';
  return '#eee';
}

/**
 * HELPER: High-level summary text for gear logistics.
 */
function generateQuickAdvice(check, isSunny) {
  let text = "Conditions look stable for a standard gear selection.";
  let color = "inherit";
  
  // CRITICAL: Parse strings ("90%", "54 km/h") into numbers for comparison
  const wind = parseInt(check.wind) || 0;
  const rain = parseInt(check.rain) || 0;
  const temp = parseInt(check.temp) || 0;
  const feel = parseInt(check.feel) || 0;

  if (wind >= 30) {
    text = `🚩 <b>Gale Winds (${wind}km/h)</b>; high resistance and safety risk, exercise extreme caution.`;
    color = "#ff7675";
  } else if (rain > 70) {
    text = `⛈️ <b>Very wet (${rain}%)</b>; heavy rain/storms expected, ensure full waterproofs.`;
    color = "#ff7675";
  } else if (feel < 5) {
    text = `🧊 <b>Freezing conditions (${feel}°C)</b>; high thermal demand, pack heavy layers.`;
    color = "#3498db";
  } else if (temp > 35) {
    text = `🥵 <b>Extreme Heat (${temp}°C)</b>; severe thermal stress risk, avoid peak exposure.`;
    color = "#ff7675";
  } else if (feel < 11) {
    text = "❄️ <b>Cold overall</b>; body will lose heat fast, pack extra clothing layers.";
    color = "#3498db";
  } else if (temp > 30) {
    text = `🔥 <b>Very hot (${temp}°C)</b>; prioritize hydration and heat management.`;
    color = "#e67e22";
  } else if (rain > 40) {
    text = `🌧️ <b>Rainy (${rain}%)</b>; consistent rain likely, waterproof shell required.`;
    color = "#3498db";
  } else if (isSunny) {
    text = `🌤️ <b>Sunny (${temp}°C)</b>; standard light gear with sun protection.`;
    color = "#f1c40f";
  } else if (rain > 15) {
    text = `🌦️ <b>Showers possible (${rain}%)</b>; keep a light shell accessible.`;
    color = "#3498db";
  }
  
  return { text, color };
}

/**
 * Generates all weather-related hazard advice based on current mission parameters.
 */
function getHazardAdvice(p) {
  let adv = [];
  const { check, weatherObj, isSunny, isHighIntensity, dogComing, duration, isNight, missionScore, conditionLower, isStaticDog, act, isLowVisibility, humidity, isDropping } = p;
  const dogColdLimit = 11;
  const windSpeed = check.wind;
  const isCold = check.feel < 12;

  // 1. Temperature / Dog Care
  if (check.temp <= 11 && check.temp >= 7) {
    adv.push(wrapAdv(`It's ${check.temp}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING'));
    if (isStaticDog && check.temp <= dogColdLimit) {
      adv.push(wrapAdv(`${dogColdLimit}°C is the thermal limit for your dog's coat type. Ensure she has a wind-blocker/blanket.`, "dog", "🐾 DOG CARE"));
    }
  }

  // 2. Solar & UV
  const currentUvi = check.uvi || 0;
  if (currentUvi >= 3) {
    const risk = currentUvi >= 11 ? "EXTREME" : (currentUvi >= 8 ? "VERY HIGH" : (currentUvi >= 6 ? "HIGH" : "MODERATE"));
    const spf = currentUvi >= 11 ? "50+" : (currentUvi >= 8 ? "50" : (currentUvi >= 6 ? "30-50" : "30"));
    adv.push(wrapAdv(`Actual UV Index is ${currentUvi} (${risk}). Sun protection essential: Apply SPF ${spf}.`, "warning", "☀️ UV RADIATION ALERT"));
  } else if (check.temp > 25) {
    adv.push(wrapAdv("High UV radiation likely. Apply SPF 30+ and wear a wide-brimmed hat or sun hoodie.", "warning", "☀️ UV INDEX ALERT"));
  }

  // 3. Hydration & Heat Stress
  if (currentUvi >= 6 && check.temp >= 25) {
    adv.push(wrapAdv("High UV and warm temperatures increase fluid loss. Prioritize consistent hydration and consider electrolyte supplements.", "nutrition", "💧 HYDRATION ALERT"));
  }
  if (weatherObj && weatherObj.peak) {
    const peakTemp = parseInt(weatherObj.peak.temp);
    const peakUvi = weatherObj.peak.uvi || 0;
    if (peakTemp >= 28 && peakUvi >= 7) {
      adv.push(wrapAdv(`Peak conditions (${peakTemp}°C, UV ${peakUvi}) will trigger extreme sweat rates. Increase intake to ~750ml-1L per hour during the afternoon peak.`, "nutrition", "💧 PEAK HYDRATION"));
    }
  }
  if (check.temp >= 30 && check.humidity >= 70) {
    adv.push(wrapAdv("High humidity prevents sweat from evaporating, significantly increasing internal body temperature. Extreme heat stroke risk. Reduce intensity and find shade.", "warning", "🌡️ HEAT STROKE RISK"));
  }
  if (check.temp > 32 && check.humidity > 60) {
    adv.push(wrapAdv("High humidity prevents sweat from evaporating, significantly increasing internal body temperature. Extreme heat stroke risk. Reduce intensity and find shade immediately.", "warning", "🌡️ HEAT STROKE RISK"));
  }

  // 4. Stale Data Warning
  if (weatherObj && weatherObj.lastUpdatedRaw) {
    const dataAgeMins = (Date.now() - weatherObj.lastUpdatedRaw) / (1000 * 60);
    if (dataAgeMins > 120) {
      const ageHrs = (dataAgeMins / 60).toFixed(1);
      adv.push(wrapAdv(`Forecast data is ${ageHrs}h old. Weather in dynamic environments can shift rapidly; refresh for maximum precision.`, "warning", "🔄 STALE DATA ALERT"));
    }
  }

  // 5. Extreme Heat & Dog Safety
  if (check.temp > 30) {
    if (check.temp > 35) {
      adv.push(wrapAdv("Avoid activity between 14:00 and 18:00 to prevent thermal stress.", "warning", "🔥 EXTREME HEAT"));
      adv.push(wrapAdv("High salt loss in dry heat. Water alone is insufficient.", "nutrition", "🧂 ELECTROLYTES"));
    }
    if (dogComing) {        
      adv.push(wrapAdv("Asphalt is likely >45°C. Do the '7-second hand test'.", "dog", "🐾 PAW SAFETY"));
      if (check.temp > 33) adv.push(wrapAdv("Wet her fur to assist evaporative cooling.", "dog", "🌡️ DOG COOLING"));
    }
    adv.push(wrapAdv("Difficulty is 'Heat Challenged'. Use ultra-breathable, light-colored fabrics (sun hoodies) and consider a wet neck-gaiter to lower core temperature via evaporation.", "clothing", "👕 HEAT MANAGEMENT"));
  }

  // 6. Cold Stress
  if (check.feel < 7) {
    adv.push(wrapAdv(`RealFeel is ${check.feel}°C. Your body burns ~20% more fuel to stay warm.`, 'warning', '🧊 COLD ALERT'));
    if (dogComing) {
      let dogColdNote = isStaticDog ? 
        `At ${check.feel}°C, a static small breed dog is at high risk. Use a **thermal coat + insulated base**.` :
        `Even while active, your dog needs protection below ${dogColdLimit}°C. Keep dry to prevent hypothermia.`;
      adv.push(wrapAdv(dogColdNote, "dog", "🐾 DOG THERMAL CARE"));
    }
  }

  // 7. Wind & Aerodynamics
  if (windSpeed > 10) {
    if (isCold) adv.push(wrapAdv(`${windSpeed} km/h winds. High-collar shell recommended.`, "weather", "💨 WIND CHILL"));
    if (dogComing) {
      if (isStaticDog) adv.push(wrapAdv("Close trailer mesh to stop the 'wind-tunnel' effect.", "dog", "🐾 DOG WIND-BLOCK"));
      else if (isCold) adv.push(wrapAdv("Small dogs need a wind-proof layer today.", "dog", "🐾 DOG COAT"));
    }
    if (act.includes("cycling") && windSpeed > 20) adv.push(wrapAdv("Heavy headwind detected. Adjust energy intake +15%.", "nutrition", "🚲 DRAG ALERT"));
  }
  if (windSpeed > 40) adv.push(wrapAdv("Winds >40 km/h. High risk for trailers. Consider postponing.", "warning", "⚠️ GALE WARNING"));
  if (check.wind > 30) adv.push(wrapAdv("Crosswinds in open plains can be dangerous for loaded bikes.", "warning", "🚩 HIGH WINDS"));

  // 8. Clothing & Accessories
  if (isSunny && !isNight) adv.push(wrapAdv("High solar intensity. Protect your eyes from UV glare.", "info", "🕶️ SUNGLASSES"));
  if (conditionLower.includes("clear") && !isNight) adv.push(wrapAdv("Intense direct sunlight forecast. A breathable sun hoodie or wide-brimmed hat is highly recommended to manage radiant heat gain.", "clothing", "🧢 SOLAR PROTECTION"));
  if (!conditionLower.includes("rain") && (conditionLower.includes("cloud") || conditionLower.includes("overcast"))) {
    adv.push(wrapAdv("Overcast skies can feel deceptively cool due to the lack of direct sun. A light windshell or gilet is recommended for breaks even if no rain is expected.", "clothing", "☁️ OVERCAST TIP"));
  }
  if (check.feel < 10) {
    if (check.feel < 4) {
      adv.push(wrapAdv("Fleece-lined neck seal is critical.", "clothing", "🧣 THERMAL BUFF"));
      adv.push(wrapAdv("15% heat retention boost.", "clothing", "🧶 BEANIE"));
    } else {
      adv.push(wrapAdv("Blocks the chill without overheating.", "clothing", "🧣 LIGHT BUFF"));
    }
  }

  // 9. Rain & Visibility
  if (check.label.toLowerCase().includes("rain")) adv.push(wrapAdv("Wet fur loses 90% insulation. Dry 🐾 immediately after.", "dog", "🌧️ WET DOG"));
  if (check.rain > 40) adv.push(wrapAdv(`${check.rain}% chance. Flash storms possible.`, "weather", "🌧️ RAIN ALERT"));
  if (missionScore < 40 && (check.feel < 10 || check.rain > 30)) adv.push(wrapAdv("Critical risk of hypothermia due to low safety margin in cold/wet conditions. Prioritize staying dry and keeping your core warm.", "warning", "🌡️ HYPOTHERMIA RISK"));
  if (isLowVisibility) adv.push(wrapAdv("Low visibility detected. Use a headlamp even during the day and wear high-visibility gear.", "warning", "🌫️ VISIBILITY ALERT"));

  // 10. Night Operations
  if (duration === 'quick' && isNight) {
    if (check.feel < 5) adv.push(wrapAdv("Night mission in cold weather. Batteries drain faster. Carry spares and keep electronics close to your body.", "warning", "🔋 BATTERY MANAGEMENT"));
    adv.push(wrapAdv("Mission starting after dark. Technical navigation is significantly more difficult; verify your GPS tracks and prioritize high-lumen output.", "warning", "🔦 NIGHT NAVIGATION"));
  }

  // 11. Logistics & Gear
  if (humidity > 85 && (isDropping || check.temp < 15)) adv.push(wrapAdv("High humidity + dropping temperatures detected. Significant tent condensation likely. Keep down gear away from walls.", "weather", "💧 CONDENSATION WARNING"));
  if (check.temp < 5) adv.push(wrapAdv("Cold temperatures significantly reduce Li-ion capacity. Sleep with your powerbank and phone inside your sleeping bag.", "nutrition", "🔋 BATTERY DRAIN"));
  if (check.temp > 32) adv.push(wrapAdv("High heat increases battery internal resistance. Avoid charging devices in direct sunlight or enclosed bike bags.", "warning", "🔋 THERMAL STRESS"));
  if (act.includes("cycling")) {
    const nutritionTxt = check.temp > 30 ? "Prioritize liquid carbs over solids." : "Aim for 30-60g carbs/hr.";
    adv.push(wrapAdv(nutritionTxt, "nutrition", "🚲 FUELING STRATEGY"));
  }
  
  const now = new Date();
  if (now.getMonth() >= 3 && now.getMonth() <= 8) adv.push(wrapAdv("It's bug season. Pack your head net for stops near water.", "info", "🦟 MOSQUITO NET"));
  
  if (check.feel > 15) adv.push(wrapAdv("Light 25-30L is sufficient for these temps.", "clothing", "🎒 PACK SELECTION"));
  else adv.push(wrapAdv("Large 40L needed for extra insulation/layers.", "clothing", "🎒 PACK SELECTION"));

  return adv;
}

/**
 * Calculates the Mission Score (out of 100) based on weather, intensity, and gear.
 */
function calculateMissionScore(params) {
  const {
    isHighIntensity, weatherObj, duration, startDate,
    statusEmoji, check, isSunny, isNight, isNearSunset, hasHeadlamp, isLowVisibility
  } = params;

  let missionScore = 100;
  let scoreExplanation = "Mission Score Calculation:\n• Base: 100\n";
  const startIdx = parseInt(startDate) || 0;

  let maxWindOverall = 0;
  let maxRainOverall = 0;
  let minTempOverall = Infinity;
  let maxTempOverall = -Infinity;
  let maxUviOverall = 0;

  // 1. Intensity Impact
  if (isHighIntensity) {
    missionScore -= 10;
    scoreExplanation += "• -10: High intensity activity\n";
  }

  // 2. Environmental Conditions
  let maxWeatherSeverity = 0; // 0: Good, 1: Yellow, 2: Red
  if (weatherObj && weatherObj.days) {
    const mDay1 = weatherObj.days[startIdx];
    const mDay2 = weatherObj.days[startIdx + 1];

    // Look for the WORST conditions across the mission duration
    const slots = [mDay1.peak, mDay1.cold, mDay1.start];
    if (startIdx === 0) slots.push(weatherObj.current);
    if (duration === 'overnight' && mDay2) {
      slots.push(mDay2.cold, mDay2.peak);
    }

    slots.forEach(slot => {
      if (!slot) return;
      const t = parseInt(slot.temp);
      const f = parseInt(slot.feel);
      const w = parseInt(slot.wind);
      const r = parseInt(slot.rain);
      maxWindOverall = Math.max(maxWindOverall, w); // Update the overall max wind
      maxRainOverall = Math.max(maxRainOverall, r); // Update the overall max rain
      maxUviOverall = Math.max(maxUviOverall, parseInt(slot.uvi || 0));

      // Red if: wind >= 30, rain > 70, freezing, extreme heat (>= 35), or extreme wind chill (feel < -2)
      if (w >= 30 || r > 70 || t >= 35 || t < 0 || f < -2) maxWeatherSeverity = 2;
      // Yellow if: wind >= 15, rain > 40, chilly (<10), wind chill (<7), UV >= 8, or heat vs intensity
      else if (maxWeatherSeverity < 1 && 
              (w >= 15 || r > 40 || t < 10 || f < 7 || (isHighIntensity ? t >= 25 : t >= 30))) maxWeatherSeverity = 1;
    });
    
    // If weatherObj is available, update overall min/max temps and UVI
    minTempOverall = Math.min(minTempOverall, ...slots.filter(s => s).map(s => parseInt(s.temp)));
    maxTempOverall = Math.max(maxTempOverall, ...slots.filter(s => s).map(s => parseInt(s.temp)));

    // Penalties based on overall worst conditions
    if (maxWindOverall >= 25) {
      const windPenalty = Math.round((maxWindOverall - 25) * (maxWindOverall > 45 ? 1.5 : 1));
      missionScore -= windPenalty;
      scoreExplanation += `• -${windPenalty}: High wind impact (${maxWindOverall} km/h overall)\n`;
    }
    if (maxRainOverall > 30) {
      const rainPenalty = Math.round(maxRainOverall / 3.5);
      missionScore -= rainPenalty;
      scoreExplanation += `• -${rainPenalty}: Precipitation hazard (${maxRainOverall}% overall)\n`;
    }

    // This section is for shifts between Day 1 and Day 2, which is distinct from overall max/min
    // Penalty for Mission Shifts (Temp Drops / Wind Spikes)
    if (duration === 'overnight' && mDay2) {
      const tShift = parseInt(mDay1.peak.temp) - parseInt(mDay2.peak.temp);
      if (tShift >= 8) {
        missionScore -= 10;
        scoreExplanation += `• -10: Sharp temp drop detected (${tShift}°C)\n`;
      }
      const wShift = parseInt(mDay2.peak.wind) - parseInt(mDay1.peak.wind);
      if (wShift >= 20) {
        missionScore -= 15;
        scoreExplanation += `• -15: Significant wind spike Day 2 (+${wShift} km/h)\n`;
      }
    }
  } else {
    // Manual mode or fallback: Use the values from the 'check' object provided by the wizard
    if (statusEmoji !== "🟢") maxWeatherSeverity = statusEmoji === "🔴" ? 2 : 1;
    maxTempOverall = check.temp;
    minTempOverall = check.temp;
    maxWindOverall = check.wind;
    maxRainOverall = check.rain;
    maxUviOverall = check.uvi || 0;
  }

  if (maxWeatherSeverity === 2) {
    missionScore -= 35;
    scoreExplanation += "• -35: Extreme alert found in forecast timeline\n";
  } else if (maxWeatherSeverity === 1) {
    missionScore -= 15;
    scoreExplanation += "• -15: Warning conditions found in forecast timeline\n";
  }

  // Granular Heat/Cold penalties (using overall min/max temps)
  if (maxTempOverall >= 40 || minTempOverall < -5) {
    missionScore -= 30;
    scoreExplanation += "• -30: Critical thermal danger (Overall)\n";
  } else if (maxTempOverall >= 35 || minTempOverall < 0) {
    missionScore -= 20;
    scoreExplanation += "• -20: Severe temperature stress (Overall)\n";
  } else if (maxTempOverall >= 30 || (isHighIntensity && maxTempOverall >= 25) || minTempOverall < 5) {
    missionScore -= 5;
    scoreExplanation += "• -5: Marginal temperature comfort (Overall)\n";
  }

  // UV penalties (using overall max UVI)
  if (maxUviOverall >= 8) {
    const uvPenalty = maxUviOverall >= 11 ? 20 : 10;
    missionScore -= uvPenalty;
    scoreExplanation += `• -${uvPenalty}: Dangerous UV levels (UVI ${maxUviOverall} overall)\n`;
  }

  // Radiant Heat Struggle (Direct sun + Heat) - `isSunny` is from current conditions, `check.feel` is from the current/start slot.
  if (isSunny && (maxTempOverall >= 28 || check.feel >= 28)) { // Use maxTempOverall for the heat component
    missionScore -= 10;
    scoreExplanation += `• -10: Radiant heat impact (Direct sun at ${maxTempOverall}°C overall)\n`;
  }

  // 6. Darkness & Technical Risk
  const isStartingInDark = isNight || isNearSunset;
  const isOvernight = duration === 'overnight';
  
  if (isStartingInDark) {
    missionScore -= 15;
    scoreExplanation += "• -15: High risk: Starting in low light/night\n";
  } else if (isOvernight) {
    missionScore -= 5;
    scoreExplanation += "• -5: Minor technical risk (Overnight darkness)\n";
  }

  if (isLowVisibility) {
    missionScore -= 10;
    scoreExplanation += "• -10: Visibility hazard (Fog/Mist detected)\n";
  }

  if ((isStartingInDark || isOvernight || isLowVisibility) && !hasHeadlamp) {
    missionScore -= 25;
    scoreExplanation += "• -25: Critical: No headlamp for low-visibility mission\n";
  }

  missionScore = Math.max(0, Math.min(100, Math.round(missionScore)));
  const scoreColor = missionScore > 80 ? "#2ecc71" : (missionScore > 50 ? "#f1c40f" : "#e74c3c");
  scoreExplanation += `\nFinal Score: ${missionScore}/100`;

  return { missionScore, scoreExplanation, scoreColor, maxWeatherSeverity };
}

function getRandomULTip() {
  const tips = [
    "Weigh your gear with empty water bottles to see your true 'Dry' Base Weight.",
    "Use a potato peeler to create soap flakes from a Marsella bar; it's lighter and stays dry.",
    "Ditch the heavy dry bags; high-quality Ziploc bags are lighter and transparent.",
    "Wrap a few turns of duct tape around your pump or seat post for emergency repairs.",
    "Your Buff is multi-use: it's a neck warmer, a headband, a towel, and even a pillowcase.",
    "Cut off unnecessary long straps from your bags; every 10 grams counts on a climb.",
    "If using a Capa Alpha, prioritize shells with side-zips (like Raincut Zip) to avoid internal drowning.",
    "Dry your socks overnight by placing them on your chest inside your base layer.",
    "Multi-use gear is king: your cooking pot is also your mug and your bowl.",
    "Smartwater bottles are the UL standard: lighter and more durable than most bladders.",
    "Cold-soaking breakfast (oats) saves the weight of a stove and fuel on quick trips.",
    "Pack your heaviest items close to your bike's center of gravity (frame bag).",
    "Digitalize your maps and guides; don't carry dead weight in paper unless it's a backup.",
    "Use a small piece of Tyvek as a groundsheet; it's nearly indestructible and very light.",
    "Replace heavy tent stakes with titanium needles to save significant weight.",
    "Toothbrush surgery: cut the handle in half. It’s a UL rite of passage.",
    "Repackage toiletries into tiny 5ml dropper bottles instead of carrying full tubes.",
    "A mini-Bic lighter is 10g lighter than a standard one and just as effective.",
    "Use your spare clothes inside a dry bag as a pillow instead of carrying a dedicated one.",
    "If your gear has 'loft' (like a down jacket), don't store it compressed in the bike bags.",
    "Pre-measure your carb powder into individual baggies for faster refills on the road.",
    "Weigh your dog's gear separately to understand her impact on your total rolling weight.",
    "Ditch the heavy wallet; a small rubber band and a Ziploc for IDs and cash is enough.",
    "Remove the bulky cardboard core from your emergency toilet paper roll.",
    "Check your gear after every trip: if you didn't use it, consider leaving it next time.",
    "Friction is the enemy: use a tiny bit of soap or wax on pannier hooks to stop squeaking.",
    "A small piece of a light sponge is more efficient for cleaning pots than a full scourer.",
    "Use your headlamp on your neck to avoid 'tunnel vision' and blinding your dog.",
    "Titanium spoons are the only 'luxury' worth their weight: they don't break and weigh 15g.",
    "Condensation kills warmth: never tuck your face inside your sleeping bag; breathe outside.",
    "Dehydrate toothpaste dots on parchment paper for 3 days to create ultralight 'tooth pills'.",
    "Cut your toothbrush handle in half; it’s the ultimate UL rite of passage.",
    "Use an old contact lens case to carry chamois cream on one side and sunscreen on the other.",
    "Repackage sunscreen into 10ml eye-dropper bottles; 20ml is usually enough for 3 days.",
    "Replace bulky toilet paper with a CuloClean nozzle—it fits any plastic water bottle.",
    "Seal small amounts of ointment or Betadine inside heat-sealed straw segments.",
    "A size 'S' microfiber towel is enough to dry your whole body if you wring it out frequently."
  ];

  const randomIndex = Math.floor(Math.random() * tips.length);
  return `🚀 **UL TIP**: ${tips[randomIndex]}`;
}

/**
 * Uses OpenWeather Geocoding API to turn coordinates into a City/Country string.
 */
function reverseGeocode(lat, lon) {
  const key = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
  if (!key) return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

  try {
    const url = `https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${key}`;
    const res = UrlFetchApp.fetch(url);
    const data = JSON.parse(res.getContentText());
    
    if (data && data.length > 0) {
      return `${data[0].name}, ${data[0].country}`;
    }
  } catch (e) {
    console.error("Reverse Geocode failed: " + e.toString());
  }
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

// Add this at the end to support your Gear Cave link
function getSheetUrl() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Clothing & Activities");
  return ss.getUrl() + "#gid=" + sheet.getSheetId();
}

/**
 * Retrieves the last saved mission state for the UI to reconstruct the view.
 */
function getLastMissionState() {
  const props = PropertiesService.getUserProperties();
  return {
    params: JSON.parse(props.getProperty('LAST_MISSION_STATE') || 'null'),
    result: JSON.parse(props.getProperty('LAST_RESULT') || 'null')
  };
}

/**
 * Clears the saved mission state.
 */
function clearMissionState() {
  const props = PropertiesService.getUserProperties();
  props.deleteProperty('LAST_MISSION_STATE');
  props.deleteProperty('LAST_RESULT');
}

/**
 * Global helper to map weather condition strings to emojis.
 */
function getEmoji(c, isNight = false) {
  if (!c) return isNight ? '🌙' : '🌡️';
  const cond = c.toLowerCase();
  if (cond.includes('rain') || cond.includes('drizzle')) return '🌧️';
  if (cond.includes('cloud')) return '☁️';
  if (cond.includes('clear') || cond.includes('sun')) return isNight ? '🌙' : '☀️';
  if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) return '🌫️';
  return isNight ? '🌙' : '🌡️';
}

/**
 * Determines the appropriate weather icon based on rain probability and sky conditions.
 * @param {number|string} rain - Probability of precipitation (0-100).
 * @param {string} condition - Weather condition string (e.g., "Clouds", "Clear").
 * @returns {string} Emoji representing the rain/sky state.
 */
function getRainIcon(rain, condition) {
  const r = parseInt(rain) || 0;
  const cond = (condition || "").toLowerCase();
  const isCloudy = cond.includes("cloud") || cond.includes("overcast");
  if (r > 40) return "🌧️";
  if (r > 0) return "🌦️";
  return isCloudy ? "☁️" : "☀️";
}

/**
 * Returns label, icon, and color for a given mission day index.
 */
function getMissionDayLabel(idx) {
  const icons = ["🗓️", "⏭️", "📅", "📆"];
  const names = ["TODAY", "TOMORROW", "DAY AFTER", "FOLLOWING"];
  return {
    icon: icons[idx] || "🗓️",
    name: names[idx] || "FUTURE",
    color: "#aaa"
  };
}

/**
 * Returns a thermal icon based on the "Feels Like" temperature.
 */
function getThermalIcon(feelTemp) {
  const feel = parseInt(feelTemp);
  if (isNaN(feel)) return "";
  
  let icon = "";
  let tip = "";
  let sevClass = "";

  if (feel < 0) { icon = "🧊"; tip = `Freezing (${feel}°C): Sub-zero perceived temperature. High risk of ice and frostbite.`; sevClass = "tooltip-red"; }
  else if (feel < 10) { icon = "❄️"; tip = `Cold (${feel}°C): Feels below 10°C. Risk of chill; insulation required.`; sevClass = "tooltip-yellow"; }
  else if (feel >= 35) { icon = "🥵"; tip = `Extreme Heat (${feel}°C): Perceived temp above 35°C. Risk of heat stroke.`; sevClass = "tooltip-red"; }
  else if (feel >= 30) { icon = "🔥"; tip = `High Heat (${feel}°C): Perceived temp above 30°C. Thermal stress is significant.`; sevClass = "tooltip-yellow"; }
  else if (feel >= 25) { icon = "☀️"; tip = "Warm: Perceived temp above 25°C. Pleasant summer conditions."; }

  if (!icon) return "";
  // Using custom tooltip instead of native title attribute
  return `<span class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="cursor: help; margin-left: 2px;">${icon}<div class="custom-tooltip ${sevClass}">${tip}</div></span>`;
}

/**
 * CENTRAL SEVERITY LOGIC: Determines if conditions are normal, warning, or alert.
 * @returns {Object} { severity: 0|1|2, reason: string, color: hex }
 */
function getWeatherSeverity(slot, isHighIntensity) {
  if (!slot) return { severity: 0, reason: "", color: "" };
  
  const t = parseInt(slot.temp);
  const f = parseInt(slot.feel);
  const w = parseInt(slot.wind);
  const g = slot.gust ? parseInt(slot.gust) : 0;
  const r = parseInt(slot.rain);

  // RED ALERT: Extreme conditions
  if (w >= 30 || g >= 40 || r > 70 || t >= 35 || t < 0 || f < -2) {
    let reason = "";
    if (g >= 40) reason = ` (🚩 Gusts: ${g}km/h)`;
    else if (w >= 30) reason = ` (🚩 Wind: ${w}km/h)`;
    else if (r > 70) reason = ` (⛈️ Heavy Rain: ${r}%)`;
    else if (t >= 35) reason = ` (🥵 Heat: ${t}°C)`;
    else if (t < 0) reason = ` (🧊 Freezing: ${t}°C)`;
    else if (f < -2) reason = ` (🥶 Wind Chill: ${f}°C)`;
    return { severity: 2, reason, color: '#ff7675' };
  }

  // YELLOW WARNING: Marginal or stressing conditions
  if (w >= 15 || r > 40 || t < 10 || f < 7 || (isHighIntensity ? t >= 25 : t >= 30)) {
    let reason = "";
    if (r > 40) reason = ` (🌧️ Rain: ${r}%)`;
    else if (w >= 15) reason = ` (💨 Breezy: ${w}km/h)`;
    else if (f < 7) reason = ` (🥶 Wind Chill: ${f}°C)`;
    else if (t < 10) reason = ` (❄️ Cold: ${t}°C)`;
    else if (isHighIntensity && t >= 25) reason = ` (🔥 Heat: ${t}°C)`;
    return { severity: 1, reason, color: '#f1c40f' };
  }

  return { severity: 0, reason: "", color: "" };
}
