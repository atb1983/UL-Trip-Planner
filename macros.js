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

function getGearData(activity, manualTemp, cityInput, weatherMode, sleepMode = "none", duration, dogComing, userWeight, dogWeight, forceRefresh = false, startDate = "0", weatherProvider = "owm") {
  try {
    console.log(`🚀 Starting gear calculation for ${activity} at ${cityInput || 'Manual'}`);
    
    // NEXT button validation: Verify required inputs based on mode
    if (weatherMode === 'live' && (!cityInput || cityInput.trim() === "")) {
      throw new Error("Please enter a location for Live Forecast.");
    }
    if (weatherMode === 'manual' && (!manualTemp || manualTemp === "")) {
      throw new Error("Please select a temperature range for Manual Mode.");
    }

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

    const startIdx = parseInt(startDate) || 0;

    // Ensure manualTemp has a safe default if the UI dropdown value is missing
    var weather = WeatherInteractor.getWeatherData(cityInput, forceRefresh, weatherMode, duration, startIdx, manualTemp);

    var tempUsedText = "";
    var gearRange = ">18º"; // Default to warmest tier to prevent empty selection bugs
    var targetTemp = 0;
    var context = "Manual";

    const actLower = activity.toLowerCase();
    const isHighIntensity = actLower.includes("running") || actLower.includes("cycling");
    const intensityTxt = isHighIntensity ? "High Intensity" : "Standard Intensity";

    // Determine representative temp purely from the mission window
    if (weather && weather.missionSlots && weather.missionSlots.length > 0) {
      const feelTemps = weather.missionSlots.map(s => parseInt(s.feel));
      targetTemp = Math.min(...feelTemps); // Safety first: select gear tier for the coldest window encountered
      context = weather.isManual ? "Manual" : (startIdx === 0 ? "Today's Min" : "Mission Min");

      // 2. Map the temperature to Gear Tier
      const tempVal = parseFloat(targetTemp);
      let match = CONFIG.THRESHOLDS.find(t => tempVal <= t.max);
      gearRange = match ? match.label : ">18º";

      // 3. UI Label: Use Actual Temperature for reporting clarity
      // Example: "Standard Intensity | 26°C (Current temp)"
      tempUsedText = `${intensityTxt} | ${targetTemp}°C (${context})`;
    }

    var result = {
      activity: activity,
      tempUsed: targetTemp || 0,
      tempUsedText: tempUsedText,
      context: context || "Manual",
      recentRain: weather ? weather.recentRain : false,
      autoDetectedRain: weather ? weather.autoDetectedRain : false,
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
    const clothingRow = clothData.slice(1).find(row => 
      (row[0] || "").toString().toLowerCase().includes(searchAct) && 
      (row[1] || "").toString().replace(/\s+/g, '').toLowerCase() === searchTmp
    );

    if (clothingRow) {
      result.clothing = {
        active: clothingRow[2] || "-", static: clothingRow[3] || "-",
        shell: clothingRow[4] || "-", bottoms: clothingRow[5] || "-",
        gloves: clothingRow[6] || "-", acc: clothingRow[7] || "-"
      };
      result.dog.active = clothingRow[8] || "-";
      if (!isNaN(parseFloat(clothingRow[10]))) totalWeight += parseFloat(clothingRow[10]);
    }

    // 3. FETCH SLEEP SYSTEM (Sheet: Sleep System)
    if (sleepMode !== "none") {
      var sleepData = getSheet(CONFIG.SHEETS.SLEEP).getDataRange().getValues();
      var tableStart = 1;
      
      if (sleepMode === "ultralight") {
        // Find second table start
        const headerIndices = sleepData.reduce((acc, row, idx) => 
          row[0].toString().includes("Min Temp") ? [...acc, idx] : acc, []);
        if (headerIndices.length >= 2) tableStart = headerIndices[1] + 1;
      }

      const sleepRow = sleepData.slice(tableStart).find(row => 
        (row[0] || "").toString().toLowerCase().trim() === searchTmp
      );

      if (sleepRow) {
        result.sleep = {
          pad: sleepRow[1] || "-", tent: sleepRow[2] || "-",
          bag: sleepRow[3] || "-", acc: sleepRow[6] || "-",
          base: (sleepRow[4] || "-") + " + " + (sleepRow[5] || "-")
        };
        result.dog.sleep = sleepRow[7] || "-";
        if (!isNaN(parseFloat(sleepRow[8]))) totalWeight += parseFloat(sleepRow[8]);
      }
    }

    // --- DYNAMIC EXTRA GEAR SCAN ---
    let extraC = [];
    let extraD = [];
    
    const baseGearString = [
      ...Object.values(result.clothing),
      ...Object.values(result.sleep),
      result.dog.active,
      result.dog.sleep
    ].join(" ").toLowerCase();

    // Extract numeric values for hazard checking, respecting mission duration
    let peakRain = 0;
    let peakWind = 0;
    if (weather && weather.missionSlots) {
      weather.missionSlots.forEach(s => {
        if (!s) return;
        peakRain = Math.max(peakRain, parseInt(s.rain) || 0);
        peakWind = Math.max(peakWind, parseInt(s.wind) || 0);
      });
    }

    if (peakRain > 40) { extraC.push("Waterproof shell"); extraD.push("Rain cape"); }
    if (peakWind >= 15) {
      if (!baseGearString.includes("windbreaker") && !baseGearString.includes("windstopper")) extraC.push("Windbreaker");
      if (peakWind > 25) { extraC.push("Hard-shell layer"); extraD.push("Wind blocker"); }
    }
    
    const peakFeel = weather && weather.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.feel))) : targetTemp;
    if (peakFeel > 30) { extraC.push("Sun hoodie"); extraD.push("Cooling bandana"); }
    
    // Highlight extras to make them stand out as weather-driven additions
    const highlightExtras = (list) => list.length > 0 ? `<b style="color: #e67e22;">${list.join(" + ")}</b>` : "-";
    result.clothing.extra = highlightExtras(extraC);
    result.dog.extra = highlightExtras(extraD);

    const hasHeadlamp = baseGearString.includes("headlamp") || CONFIG.BASE_GEAR.some(g => g.name.toLowerCase().includes("headlamp")); 
    const nutritionTemp = weather && weather.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.temp))) : (targetTemp || 0);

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

    // --- HYDRATION & NUTRITION CHECKLIST ---
    const nutrition = _calculateRequirements({
      searchAct, duration, nutritionTemp, userWeight, dogWeight, dogComing
    });
    
    uniqueList.push(...nutrition.checklist);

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

// --- NEW HELPER FUNCTIONS FOR REFACTORING ---

/**
 * Helper to get the primary weather slot for advice and briefing.
 */
function _getWeatherCheckSlot(weatherObj, duration, startIdx) {
  const check = {
    temp: NaN, feel: NaN, wind: NaN, rain: NaN, humidity: NaN, uvi: 0,
    label: "Data Unavailable", condition: "Unknown", source: "Weather Service Failure"
  };

  if (!weatherObj) return check;

  const mDay1 = weatherObj.days[startIdx];
  if (!mDay1) return check;

  let slot;
  if (weatherObj && weatherObj.isManual) {
    slot = weatherObj.current;
    check.label = "Manual";
  } else if (duration === 'quick') {
    slot = (startIdx === 0) ? weatherObj.current : mDay1.start;
    check.label = (startIdx === 0 ? "Current " : "Start ") + mDay1.dateLabel;
  } else if (duration === 'overnight') {
    slot = mDay1.cold;
    check.label = "Minimum " + mDay1.dateLabel;
  } else { // duration === 'day'
    slot = mDay1.peak;
    check.label = "Peak Temp " + mDay1.dateLabel;
  }

  check.temp = parseInt(slot.temp); check.feel = parseInt(slot.feel); check.wind = parseInt(slot.wind);
  check.rain = parseInt(slot.rain); check.humidity = parseInt(slot.humidity); check.uvi = slot.uvi || 0;
  check.condition = slot.condition; check.source = weatherObj.isManual ? "Manual mode" : "Live Weather mode";

  return check;
}

/**
 * Helper for formatting wind gust information.
 */
function _getGustHtml(wind, gust) {
  const nGust = gust ? parseInt(gust) : 0;
  return (nGust && (nGust > wind + 12 || nGust >= 40)) ? ` <span title="Gusts up to ${nGust} km/h" style="cursor:help; font-size:0.85em; opacity:0.8; color:${getStatColor(nGust, 'wind')}">🚩 (${nGust})</span>` : '';
}

/**
 * Helper to format a single weather slot's details into a readable HTML line.
 */
function _formatWeatherSlotLine(slot, label, icon, isNight, isHighIntensity) {
  const subIconStyle = 'font-size: 0.85em; vertical-align: middle;';
  const windIcon = "💨";

  const nRain = parseInt(slot.rain);
  const nSev = WeatherInteractor.getWeatherSeverity(slot, isHighIntensity);
  const nColor = nSev.severity > 0 ? `color: ${nSev.color};` : "";
  const nWarn = nSev.severity > 0 ? `<span style="${subIconStyle}">⚠️ </span>` : "";
  const nWarnReason = nSev.severity > 0 ? nSev.reason : "";
  const nStyle = nColor ? `style="${nColor}"` : "";
  const nRainNar = WeatherInteractor.getRainNarrative(nRain);
  const rainText = nRainNar.desc ? ` (<span style="color:${nRainNar.color}"><b>${nRain}%</b></span> - <i>${nRainNar.desc}</i>)` : "";
  const finalEmoji = nRainNar.icon || WeatherInteractor.getEmoji(slot.condition, isNight);

  let line = `<span ${nStyle}>${icon} <b>${label}:</b> <b>${slot.temp}º</b> ${nWarn}${nWarnReason}${nWarnReason.trim() ? '' : ` (<b>${finalEmoji} ${slot.condition}</b>)${rainText}`}</span>`;
  line += `<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;┗ ${windIcon} <span style="color: ${getStatColor(slot.wind, 'wind')}">${slot.wind} km/h</span>${_getGustHtml(slot.wind, slot.gust)} | ${WeatherInteractor.getRainIcon(nRain, slot.condition)} <span style="color: ${getStatColor(nRain, 'rain')}">${nRain}%</span> | 💧 <span style="color: ${getStatColor(slot.humidity, 'hum')}">${slot.humidity}%</span>`;
  return { line, hasSeverity: nSev.severity > 0 };
}

/**
 * Helper to build the "Mission Plan" section of the briefing.
 */
function _buildMissionPlanSection(act, duration, userWeight, dogComing, dogWeight, startIdx, intensityIcon, durLabel) {
  const capitalizedDurLabel = durLabel.charAt(0).toUpperCase() + durLabel.slice(1);
  const missionStartDayInfo = getMissionDayLabel(startIdx);
  return `<b>📋 MISSION PLAN</b><br>` +
    `&nbsp;&nbsp;&nbsp;┣ ${missionStartDayInfo.icon} <b>Start:</b> ${missionStartDayInfo.name}<br>` +
    `&nbsp;&nbsp;&nbsp;┣ ${intensityIcon} <b>${act.charAt(0).toUpperCase() + act.slice(1)}</b> (${capitalizedDurLabel})<br>` +
    `&nbsp;&nbsp;&nbsp;┗ 👥 <b>Crew:</b> 👤 <b>${userWeight}kg</b>` + (dogComing ? ` + 🐾 <b>${dogWeight}kg</b> dog` : "");
}

/**
 * Helper to build the "Weather Conditions" section of the briefing.
 */
function _buildWeatherConditionsSection(weatherObj, weatherMode, duration, startIdx, isHighIntensity, isNight, checkForManualMode, recentRain, activity, hazardSlot, hazardLabel, hazardTime, currentMaxSev) {
  let modeLabel = "🛠️ Manual Mode";
  if (weatherObj && !weatherObj.isManual) {
    modeLabel = weatherMode === 'mock' ? "🧪 Mock Forecast" : "📡 Live Forecast";
  }
  let weatherSection = `<b>🌤️ CONDITIONS</b> (${modeLabel})`;
  let hasSignificantWeatherEvent = false;

  if (!weatherObj || weatherObj.isManual) {
    // Manual mode or weather service failure
    const manualIcon = "🌡️";
    const actualT = !isNaN(checkForManualMode.temp) ? checkForManualMode.temp : "--";
    const feelT = (checkForManualMode.feel !== undefined && !isNaN(checkForManualMode.feel)) ? checkForManualMode.feel : actualT;
    const feelHighlight = Math.abs(actualT - feelT) > 5 ? 'style="color: #ff7675; font-weight: bold;"' : '';
    const tempDisplay = (Math.abs(actualT - feelT) > 1)
      ? `<b>${actualT}º</b> (<span ${feelHighlight}>feels like <b>${feelT}º</b></span>)`
      : `<b>${feelT}º</b>`;

    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┗ ${manualIcon} <b>Set:</b> ${tempDisplay} (${checkForManualMode.label}) | 💧 ${checkForManualMode.humidity}%`;
    return { section: weatherSection, hasSignificantWeatherEvent: false };
  }

  const mDay1 = weatherObj.days[startIdx];
  if (!mDay1) return { section: weatherSection, hasSignificantWeatherEvent: false };

  // Check the entire mission window for hazards to determine if status is truly "Stable"
  if (weatherObj.missionSlots) {
    const hasHazard = weatherObj.missionSlots.some(s => WeatherInteractor.getWeatherSeverity(s, isHighIntensity).severity > 0);
    if (hasHazard) hasSignificantWeatherEvent = true;
  }

  // Start/Current Slot
  const startSlot = (startIdx === 0) ? weatherObj.current : (mDay1 && mDay1.start ? mDay1.start : weatherObj.current);
  const missionDay1Info = getMissionDayLabel(startIdx);
  const startLabel = (startIdx === 0) ? "Now" : missionDay1Info.name;
  const startIcon = (startIdx === 0) ? "🕒" : missionDay1Info.icon;
  const startLine = _formatWeatherSlotLine(startSlot, startLabel, startIcon, isNight, isHighIntensity);
  weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ${startLine.line}`;
  if (startLine.hasSeverity) hasSignificantWeatherEvent = true;

  // Peak Narrative (Day 1)
  const pRainNar = WeatherInteractor.getRainNarrative(parseInt(mDay1.peak.rain));
  const pRainText = pRainNar.desc ? ` (<span style="color:${pRainNar.color}">${pRainNar.icon} ${pRainNar.desc}: <b>${parseInt(mDay1.peak.rain)}%</b></span>)` : "";
  const peakIcon = pRainNar.icon || (parseInt(mDay1.peak.temp) > 28 ? "☀️🔴" : "☀️");
  weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ${peakIcon} 📈 <b>Peak Temp:</b> <b>${mDay1.peak.temp}º</b> (at ${mDay1.peakTime})${pRainText}`;

  // Add Explicit Hazard Window Line if it's significantly different from Start/Peak
  const startTimeStr = (startIdx === 0) ? (weatherObj ? weatherObj.lastUpdated : "") : mDay1.startTime;
  const isRedundantWithStart = hazardTime === startTimeStr;
  const isRedundantWithPeak = hazardTime === mDay1.peakTime;

  if (currentMaxSev > 0 && !isRedundantWithStart && !isRedundantWithPeak) {
    const isNightHazard = (hazardTime.startsWith("00:") || hazardTime.startsWith("2") || hazardTime.startsWith("01:"));
    const hazardLine = _formatWeatherSlotLine(hazardSlot, hazardLabel, "🚨", isNightHazard, isHighIntensity);
    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ${hazardLine.line}`;
  }

  // Overnight details (Day 2)
  if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
    const mDay2 = weatherObj.days[startIdx + 1];
    const missionDay2Info = getMissionDayLabel(startIdx + 1);
    const day2Icon = missionDay2Info.icon;
    const day2Name = missionDay2Info.name;

    // Day 2 Cold
    const cold2Line = _formatWeatherSlotLine(mDay2.cold, `${day2Name} Min`, "🌙", true, isHighIntensity);
    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ${cold2Line.line}`;
    if (cold2Line.hasSeverity) hasSignificantWeatherEvent = true;

    // Day 2 Peak
    const peak2Line = _formatWeatherSlotLine(mDay2.peak, `${day2Name} Max`, "☀️", false, isHighIntensity);
    weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ ${peak2Line.line}`;
    if (peak2Line.hasSeverity) hasSignificantWeatherEvent = true;

    // Temp Shift
    const t1Peak = parseInt(mDay1.peak.temp);
    const t2Peak = parseInt(mDay2.peak.temp);
    const diff = t2Peak - t1Peak;
    if (Math.abs(diff) >= 5) {
      hasSignificantWeatherEvent = true;
      const direction = diff > 0 ? "warmer" : "colder";
      const shiftIcon = diff > 0 ? "📈" : "📉";
      weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ <span style="color: #f1c40f;">⚠️ <b>Temp Shift:</b> Day 2 is ${Math.abs(diff)}°C ${direction} ${shiftIcon}</span>`;
    }

    // Wind Shift
    const w1Peak = parseInt(mDay1.peak.wind);
    const w2Peak = parseInt(mDay2.peak.wind);
    const wDiff = w2Peak - w1Peak;
    if (Math.abs(wDiff) >= 15) {
      hasSignificantWeatherEvent = true;
      const wDirection = wDiff > 0 ? "stronger" : "calmer";
      const wIcon = wDiff > 0 ? "🚩" : "💨🍃";
      weatherSection += `<br>&nbsp;&nbsp;&nbsp;┣ <span style="color: #f1c40f;">⚠️ <b>Wind Shift:</b> Day 2 will be ${Math.abs(wDiff)} km/h ${wDirection} ${wIcon}</span>`;
    }
  }

  // Integrated Overall Condition Message
  let statusLine = "";
  if (currentMaxSev > 0 || recentRain) {
    const gearSum = _getGearLogisticsSummary(hazardSlot, (hazardSlot.condition || "").toLowerCase().includes("sun"), isHighIntensity);
    const statusColor = currentMaxSev === 2 ? "#ff7675" : ((currentMaxSev === 1 || recentRain) ? "#f1c40f" : "inherit");
    
    statusLine = `<span style="color:${statusColor}">⚠️ <b>Status:</b></span>`;
    const indent = "&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;";

    // 1. Hazard Window always shown first
    statusLine += `<br>${indent}<span style="color:${statusColor}">┣ 🕒 <b>Critical Timing:</b> ${hazardTime || 'N/A'} (<i>${hazardLabel}</i>)</span>`;

    if (recentRain) {
      const isCycling = activity.toLowerCase().includes("cycl");
      statusLine += `<br>${indent}<span style="color:${statusColor}">┣ 🪵 <b>${isCycling ? "Slippery Tarmac" : "Muddy Trails"}</b></span>`;
    }

    // 2. Specific Forecast Alert shown as the final branch
    statusLine += `<br>${indent}┗ <span style="color:${gearSum.color}">${gearSum.text}</span>`;
  } else {
    statusLine = `🌬️ <b>Status:</b> Stable environment forecast.`;
  }
  weatherSection += `<br>&nbsp;&nbsp;&nbsp;┗ ${statusLine}`;

  return { section: weatherSection, hasSignificantWeatherEvent };
}

/**
 * Helper to build the "Visibility" section of the briefing.
 */
function _buildVisibilitySection(isNight, isNearSunset, isLowVisibility, minsToSunset, hasPrecipitation) {
  let visIcon = isLowVisibility ? "🌫️" : (isNight ? "🌙" : "🌇");
  let visTitle = (isLowVisibility && hasPrecipitation) ? "CRITICAL VISIBILITY" : (isLowVisibility ? "VISIBILITY HAZARD" : (isNight ? "NIGHT MISSION" : "SUNSET ALERT"));
  let visColor = isNight ? "#9b59b6" : (isNearSunset ? "#f39c12" : "#a29bfe");
  let visDetail = "";

  if (isNight) visDetail = "Ambient light is zero. Use high-lumen output for technical sections.";
  else if (isNearSunset) visDetail = `Golden hour is active. Sunset in <b>${minsToSunset} mins</b>. Light will drop rapidly.`;
  else if (isLowVisibility) {
    visDetail = hasPrecipitation 
      ? "Dangerous combination of <b>fog and precipitation</b>. Depth perception is compromised. Use active lighting and reflective gear."
      : "Fog/Mist reduces contrast. Keep the crew in sight and use reflective gear or active beacons.";
  }

  let visibilitySection = `👁️ <b>VISIBILITY:</b> <b class="vis-alert-pulse" style="color: ${visColor}">${visIcon} ${visTitle}</b>`;
  visibilitySection += `<br>&nbsp;&nbsp;&nbsp;┗ <span style="color: ${visColor}; opacity: 0.9; font-style: italic;">${visDetail}</span>`;
  return visibilitySection;
}

/**
 * Helper to build the "Gear & Logistics" section of the briefing.
 */
function _buildGearAndLogisticsSection(gearRange, sleepTxt, minTemp) {
  return `<b>🛡️ GEAR & LOGISTICS</b><br>` +
    `&nbsp;&nbsp;&nbsp;┗ 🚀 <b>Setup:</b> <b>${gearRange}</b> <i style="opacity: 0.75; font-size: 0.9em;">(due to <b>${minTemp}º</b> min. perceived temp)</i>${sleepTxt}`;
}

/**
 * Helper to generate the initial quick advice summary based on primary weather slot.
 */
function _getInitialQuickAdvice(check, isSunny) {
  let text = "Conditions look stable for a standard gear selection.";
  let color = "inherit";

  if (check.feel < 10) {
    text = "It will be ❄️ <b>cold overall</b>, so pack some extra clothing layers.";
    color = "#3498db"; // Cold Blue
  } else if (check.temp > 30) {
    text = `It will be 🔥 <b>very hot (${check.temp}°C)</b>; prioritize hydration and heat management.`;
    color = "#e67e22"; // Heat Orange
  } else if (check.rain > 70) {
    text = `It will be ⛈️ <b>very wet (${check.rain}%)</b>; heavy rain expected, ensure full waterproofs.`;
    color = "#e74c3c"; // Alert Red
  } else if (check.rain > 40) {
    text = `It will be 🌧️ <b>rainy (${check.rain}%)</b>; consistent rain likely, waterproof shell required.`;
    color = "#ff7675"; // Alert Red
  } else if (isSunny && check.temp > 25) {
    text = `It will be ☀️ <b>very sunny (${check.temp}°C)</b>; sun protection and extra water are essential.`;
    color = "#f1c40f"; // Sun Yellow
  } else if (isSunny) {
    text = `It will be 🌤️ <b>sunny (${check.temp}°C)</b>; standard light gear with sun protection.`;
    color = "#f1c40f";
  } else if (check.rain > 15) {
    text = `🌦️ <b>showers possible (${check.rain}%)</b>; keep a light shell accessible.`;
    color = "#3498db"; // Rain Blue
  }
  return { text, color };
}

/**
 * Helper to get a qualitative hotness descriptor.
 */
function _getHotnessDescriptor(feelTemp) {
  if (feelTemp >= 34) return "very hot";
  if (feelTemp >= 27) return "hot";
  if (feelTemp >= 22) return "warm";
  if (feelTemp >= 15) return "pleasant";
  if (feelTemp >= 5) return "chilly";
  return "freezing";
}

/**
 * Helper to get a qualitative windiness descriptor.
 */
function _getWindinessDescriptor(windSpeed) {
  if (windSpeed >= 30) return "extremely windy";
  if (windSpeed >= 18) return "windy";
  if (windSpeed >= 8) return "breezy";
  return "calm";
}

// --- END NEW HELPER FUNCTIONS ---

function getAdvice(weatherObj, duration, targetTemp, weatherMode, activity, dogComing, tempUsedText, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate = "0") {
  var adv = [];
  var act = activity.toLowerCase();
  const startIdx = parseInt(startDate) || 0;

  // 1. Determine primary weather slot for advice and briefing
  const check = _getWeatherCheckSlot(weatherObj, duration, startIdx);

  // 2. Calculate derived properties
  const isHighIntensity = (act.includes("running") || act.includes("cycling"));
  const uv = WeatherInteractor.getUVNarrative(check.uvi);
  const conditionLower = (check.condition || "stable").toLowerCase();
  const isLowVisibility = conditionLower.includes("fog") || conditionLower.includes("mist") || conditionLower.includes("haze");
  const isSunny = conditionLower.includes("clear") || conditionLower.includes("sun");

  // Sunset/sunrise proximity checks
  const currentTime = (weatherObj && weatherObj.dt) ? weatherObj.dt : (Date.now() / 1000);
  const sunsetTime = (weatherObj && weatherObj.sunsetRaw) ? weatherObj.sunsetRaw : 0;
  const sunriseTime = (weatherObj && weatherObj.sunriseRaw) ? weatherObj.sunriseRaw : 0;
  const hoursToSunset = (sunsetTime - currentTime) / 3600;
  const minsToSunset = Math.round(hoursToSunset * 60);
  const currentCondition = (weatherObj && weatherObj.current) ? weatherObj.current.condition.toLowerCase() : "stable";
  const sunsetThreshold = (currentCondition.includes('cloud') || currentCondition.includes('overcast')) ? 120 : 90; // 2 hours for cloudy, 1.5 hours for clear
  const isNearSunset = startIdx === 0 && duration !== 'overnight' && minsToSunset > 0 && minsToSunset < sunsetThreshold;
  const isNight = weatherObj && !weatherObj.isManual && startIdx === 0 && (currentTime > sunsetTime || currentTime < sunriseTime);

  // 3. Calculate Mission Score
  const scoreData = calculateMissionScore({
    isHighIntensity, weatherObj, duration, startDate,
    statusEmoji: "🟢", check, isSunny, isNight, isNearSunset, hasHeadlamp, isLowVisibility
  });
  const { missionScore, scoreExplanation, scoreColor, maxWeatherSeverity } = scoreData;
  const scoreAlertIcon = missionScore < 40 ? "⚠️ " : "";
  const scorePulseClass = missionScore < 40 ? "vis-alert-pulse" : "";

  // 4. Determine Briefing Color and Status Emoji
  const briefingColor = maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green");
  const statusEmoji = maxWeatherSeverity === 2 ? "🔴" : (maxWeatherSeverity === 1 ? "🟡" : "🟢"); // This is not used directly in the briefing, but kept for consistency.

  // 5. Prepare common briefing variables
  const intensityIcon = act.includes("running") ? "🏃" : (act.includes("cycling") ? "🚴" : "🥾");
  const durationTxt = duration === 'quick' ? 'Quick Out' : (duration === 'day' ? 'Full Day' : 'Overnight');
  const durLabel = duration === 'quick' ? 'quick out (2-3h)' : durationTxt.toLowerCase();
  const isStaticDog = (act.includes("cycling") && dogComing);
  const windIcon = "💨";
  const sleepTxt = (duration === 'overnight') ? ` and a <b>${sleepMode} sleep system</b>` : "";

  // 6. Generate Quick Advice Summary (for the old quickAdvice block)
  const initialQuickAdvice = _getInitialQuickAdvice(check, isSunny);
  let quickAdvice = initialQuickAdvice.text; // Not directly used in the final briefing, but was in original.
  let qaColor = initialQuickAdvice.color; // Not directly used in the final briefing, but was in original.

  // 7. Prepare Temperature Display
  const actualT = !isNaN(check.temp) ? check.temp : "--";
  const feelT = !isNaN(check.feel) ? check.feel : actualT;
  
  const feelHighlight = Math.abs(actualT - feelT) > 5 ? 'style="color: #ff7675; font-weight: bold;"' : '';
  const tempDisplay = (Math.abs(actualT - feelT) > 1) 
    ? `<b>${actualT}°C</b> (<span ${feelHighlight}>feels like <b>${feelT}°C</b></span>)` 
    : `<b>${feelT}°C</b>`;

  // 8. Prepare Qualitative Descriptors (Hotness, Windiness)
  const feelNow = (weatherObj && weatherObj.current) ? parseInt(weatherObj.current.feel) : (check.feel || 0);
  const windNow = (weatherObj && weatherObj.current) ? parseInt(weatherObj.current.wind) : (check.wind || 0);
  
  const hotness = _getHotnessDescriptor(feelNow);
  const windiness = _getWindinessDescriptor(windNow);

  // 9. Generate Detailed Hazard Advice
  const isDropping = (weatherObj && weatherObj.current && weatherObj.days[startIdx] && weatherObj.days[startIdx].cold) ? (parseInt(weatherObj.current.temp) > parseInt(weatherObj.days[startIdx].cold.temp)) : false;
  adv = getHazardAdvice({
    check, weatherObj, isSunny, isHighIntensity, dogComing, duration, isNight, missionScore,
    conditionLower, isStaticDog, act, isLowVisibility, humidity: check.humidity,
    isDropping, minsToSunset, hasHeadlamp, sunsetTime, sunriseTime, currentTime, startIdx,
    targetTemp, userWeight, dogWeight, sleepMode, gearRange, tempUsedText, uv
  });

  let briefingLines = [];

  // 1. MISSION PLAN & CREW
  briefingLines.push(_buildMissionPlanSection(act, duration, userWeight, dogComing, dogWeight, startIdx, intensityIcon, durLabel));

  // 1. DYNAMIC HAZARD SCANNING (Pre-calculating to inform the Status area)
  let hazardSlot = check;
  let hazardLabel = (startIdx === 0 && duration === 'quick') ? "Now" : "Start";
  let hazardTime = (startIdx === 0 && duration === 'quick') ? (weatherObj ? weatherObj.lastUpdated : "") : (weatherObj && weatherObj.days && weatherObj.days[startIdx] ? weatherObj.days[startIdx].startTime : "");
  let currentMaxSev = WeatherInteractor.getWeatherSeverity(check, isHighIntensity).severity;

  // Scan Specifically to preserve metadata (time/label) for hazard reporting
  if (weatherObj && weatherObj.days && weatherObj.days[startIdx]) {
    const scanSlots = [];
    const d1 = weatherObj.days[startIdx];
    
    // Add Peak and Hourly from Day 1
    scanSlots.push({ slot: d1.peak, label: "Peak Conditions", time: d1.peakTime });
    if (d1.hourly) {
      const hourlyLimit = (duration === 'quick') ? 3 : 99;
      d1.hourly
        .filter(h => h.delta <= hourlyLimit)
        .forEach(h => scanSlots.push({ slot: h.slot, label: `+${h.delta}h Window`, time: h.time }));
    }

    // If overnight, scan Day 2
    if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
      const d2 = weatherObj.days[startIdx + 1];
      scanSlots.push({ slot: d2.cold, label: "Day 2 Min", time: d2.coldTime });
      scanSlots.push({ slot: d2.peak, label: "Day 2 Max", time: d2.peakTime });
    }

    scanSlots.forEach(item => {
      const sev = WeatherInteractor.getWeatherSeverity(item.slot, isHighIntensity).severity;
      const isWorse = sev > currentMaxSev;
      const isEquallyBadButWetter = (sev === currentMaxSev && parseInt(item.slot.rain) > (parseInt(hazardSlot.rain) || 0));
      
      if (isWorse || isEquallyBadButWetter) {
        currentMaxSev = sev;
        hazardSlot = item.slot;
        hazardLabel = item.label;
        hazardTime = item.time;
      }
    });
  }

  // 2. CONDITIONS & STATUS Section
  const weatherSectionResult = _buildWeatherConditionsSection(
    weatherObj, weatherMode, duration, startIdx, isHighIntensity, isNight, check, 
    weatherObj ? weatherObj.recentRain : false, act, hazardSlot, hazardLabel, hazardTime, currentMaxSev
  );
  briefingLines.push(weatherSectionResult.section);

  // 3. VISIBILITY Section
  if (weatherObj && (isNight || isNearSunset || isLowVisibility)) {
    briefingLines.push(_buildVisibilitySection(isNight, isNearSunset, isLowVisibility, minsToSunset));
  }

  // 4. GEAR & LOGISTICS
  briefingLines.push(_buildGearAndLogisticsSection(gearRange, sleepTxt, targetTemp));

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
 * @deprecated This helper is no longer used directly in getAdvice after refactoring.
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
    check.label = "Peak Temp";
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
 * HELPER: High-level summary text for gear logistics (used in the briefing's GEAR & LOGISTICS section).
 * Renamed from generateQuickAdvice to avoid confusion with _getInitialQuickAdvice.
 */
function _getGearLogisticsSummary(check, isSunny, isHighIntensity) {
  const sev = WeatherInteractor.getWeatherSeverity(check, isHighIntensity);
  // Default to technical reason if a hazard exists, otherwise default to stable message
  let text = sev.severity > 0 ? `⚠️ <b>Forecast Alert:</b> ${sev.reason}` : "Conditions look stable for a standard gear selection.";
  let color = sev.severity > 0 ? sev.color : "inherit"; 
  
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
    color = "#ff7675";
  } else if (isSunny && sev.severity === 0) {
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
  const {
    check, weatherObj, isSunny, isHighIntensity, dogComing, duration, isNight, missionScore,
    conditionLower, isStaticDog, act, isLowVisibility, humidity, isDropping,
    minsToSunset, hasHeadlamp, sunsetTime, sunriseTime, currentTime, startIdx = 0,
    targetTemp, userWeight, dogWeight, sleepMode, gearRange, tempUsedText, uv
  } = p;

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
  if (currentUvi >= 3 && !isNight) { // Only show UV alert if not night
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
  if (weatherObj && weatherObj.days && weatherObj.days[startIdx] && weatherObj.days[startIdx].peak) {
    const dayPeak = weatherObj.days[startIdx].peak;
    const peakTemp = parseInt(dayPeak.temp);
    const peakUvi = dayPeak.uvi || 0;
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
  if (check.condition.toLowerCase().includes("rain") && dogComing) adv.push(wrapAdv("Wet fur loses 90% insulation. Dry 🐾 immediately after.", "dog", "🌧️ WET DOG"));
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

  // 1. Intensity Impact
  if (isHighIntensity) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.INTENSITY_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.INTENSITY_PENALTY}: High intensity activity\n`;
  }

  // 2. Environmental Conditions
  let maxWeatherSeverity = 0; // 0: Good, 1: Yellow, 2: Red
  let maxRainOverall = 0;
  let minTempOverall = Infinity;
  let maxTempOverall = -Infinity;
  let maxUviOverall = 0;

  if (weatherObj && weatherObj.missionSlots && weatherObj.missionSlots.length > 0) {
    weatherObj.missionSlots.forEach(slot => {
      if (!slot) return;
      const t = parseInt(slot.temp);
      const f = parseInt(slot.feel);
      const w = parseInt(slot.wind);
      const r = parseInt(slot.rain);
      const u = parseInt(slot.uvi || 0);

      maxWindOverall = Math.max(maxWindOverall, w); // Update the overall max wind
      maxRainOverall = Math.max(maxRainOverall, r); // Update the overall max rain
      maxUviOverall = Math.max(maxUviOverall, u);
      minTempOverall = Math.min(minTempOverall, t); // Update min temp
      maxTempOverall = Math.max(maxTempOverall, t); // Update max temp

      // Red if: wind >= 30, rain > 70, freezing, extreme heat (>= 35), or extreme wind chill (feel < -2)
      if (w >= 30 || r > 70 || t >= CONFIG.SCORE_THRESHOLDS.THERMAL_SEVERE_HIGH || t < CONFIG.SCORE_THRESHOLDS.THERMAL_SEVERE_LOW || f < -2) maxWeatherSeverity = 2;
      // Yellow if: wind >= 15, rain > 40, chilly (<10), wind chill (<7), UV >= 8, or heat vs intensity
      else if (maxWeatherSeverity < 1 && 
              (w >= 15 || r > 40 || t < 10 || f < 7 || (isHighIntensity ? t >= CONFIG.SCORE_THRESHOLDS.THERMAL_MARGINAL_HIGH_INTENSITY_TEMP : t >= CONFIG.SCORE_THRESHOLDS.THERMAL_MARGINAL_HIGH))) maxWeatherSeverity = 1;
    });
    
    // Penalty for recent rain / Muddy conditions
    if (weatherObj.recentRain) {
      missionScore -= 10;
      scoreExplanation += `• -10: Recent heavy rain / Muddy paths\n`;
    }

    // Penalties based on overall worst conditions
    if (maxWindOverall >= 25) {
      const windPenalty = Math.round((maxWindOverall - 25) * (maxWindOverall > 45 ? 1.5 : 1));
      // Ensure penalty doesn't exceed 100
      if (windPenalty > 100) windPenalty = 100;
      const finalWindPenalty = Math.round((maxWindOverall - CONFIG.SCORE_THRESHOLDS.WIND_PENALTY_START) * (maxWindOverall > 45 ? CONFIG.SCORE_THRESHOLDS.WIND_PENALTY_FACTOR_HIGH : CONFIG.SCORE_THRESHOLDS.WIND_PENALTY_FACTOR_NORMAL));
      missionScore -= finalWindPenalty;
      scoreExplanation += `• -${finalWindPenalty}: High wind impact (${maxWindOverall} km/h overall)\n`;
    }
    if (maxRainOverall > 30) {
      const rainPenalty = Math.round(maxRainOverall / 3.5);
      missionScore -= rainPenalty;
      scoreExplanation += `• -${rainPenalty}: Precipitation hazard (${maxRainOverall}% overall)\n`;
    }

    // This section is for shifts between Day 1 and Day 2, which is distinct from overall max/min
    // Penalty for Mission Shifts (Temp Drops / Wind Spikes) - still needs full day data
    const mDay1 = weatherObj.days[startIdx];
    const mDay2 = weatherObj.days[startIdx + 1];
    if (duration === 'overnight' && mDay1 && mDay2) {
      const tShift = parseInt(mDay1.peak.temp) - parseInt(mDay2.peak.temp); // Temp drop
      if (tShift >= CONFIG.SCORE_THRESHOLDS.TEMP_SHIFT_THRESHOLD) {
        missionScore -= CONFIG.SCORE_THRESHOLDS.TEMP_SHIFT_PENALTY;
        scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.TEMP_SHIFT_PENALTY}: Sharp temp drop detected (${tShift}°C)\n`;
      }
      const wShift = parseInt(mDay2.peak.wind) - parseInt(mDay1.peak.wind); // Wind increase
      if (wShift >= CONFIG.SCORE_THRESHOLDS.WIND_SHIFT_THRESHOLD) {
        missionScore -= CONFIG.SCORE_THRESHOLDS.WIND_SHIFT_PENALTY;
        scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.WIND_SHIFT_PENALTY}: Significant wind spike Day 2 (+${wShift} km/h)\n`;
      }
    }
  }
  // If missionSlots was empty (e.g., no data), use the check object as a fallback for overall metrics
  if (minTempOverall === Infinity) minTempOverall = parseInt(check.temp);
  if (maxTempOverall === -Infinity) maxTempOverall = parseInt(check.temp);

  if (maxWeatherSeverity === 2) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.SEVERITY_RED_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.SEVERITY_RED_PENALTY}: Extreme alert found in forecast timeline\n`;
  } else if (maxWeatherSeverity === 1) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.SEVERITY_YELLOW_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.SEVERITY_YELLOW_PENALTY}: Warning conditions found in forecast timeline\n`;
  }

  // Granular Heat/Cold penalties (using overall min/max temps)
  if (maxTempOverall >= CONFIG.SCORE_THRESHOLDS.THERMAL_CRITICAL_HIGH || minTempOverall < CONFIG.SCORE_THRESHOLDS.THERMAL_CRITICAL_LOW) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.THERMAL_CRITICAL_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.THERMAL_CRITICAL_PENALTY}: Critical thermal danger (Overall)\n`;
  } else if (maxTempOverall >= CONFIG.SCORE_THRESHOLDS.THERMAL_SEVERE_HIGH || minTempOverall < CONFIG.SCORE_THRESHOLDS.THERMAL_SEVERE_LOW) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.THERMAL_SEVERE_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.THERMAL_SEVERE_PENALTY}: Severe temperature stress (Overall)\n`;
  } else if (maxTempOverall >= CONFIG.SCORE_THRESHOLDS.THERMAL_MARGINAL_HIGH || (isHighIntensity && maxTempOverall >= CONFIG.SCORE_THRESHOLDS.THERMAL_MARGINAL_HIGH_INTENSITY_TEMP) || minTempOverall < CONFIG.SCORE_THRESHOLDS.THERMAL_MARGINAL_LOW) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.THERMAL_MARGINAL_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.THERMAL_MARGINAL_PENALTY}: Marginal temperature comfort (Overall)\n`;
  }

  // UV penalties (using overall max UVI)
  if (maxUviOverall >= CONFIG.SCORE_THRESHOLDS.UVI_HIGH) {
    const uvPenalty = maxUviOverall >= CONFIG.SCORE_THRESHOLDS.UVI_EXTREME ? CONFIG.SCORE_THRESHOLDS.UVI_PENALTY_EXTREME : CONFIG.SCORE_THRESHOLDS.UVI_PENALTY_HIGH;
    missionScore -= uvPenalty;
    scoreExplanation += `• -${uvPenalty}: Dangerous UV levels (UVI ${maxUviOverall} overall)\n`;
  }

  // Radiant Heat Struggle (Direct sun + Heat) - `isSunny` is from current conditions, `check.feel` is from the current/start slot.
  if (isSunny && (maxTempOverall >= CONFIG.SCORE_THRESHOLDS.RADIANT_HEAT_TEMP || parseInt(check.feel) >= CONFIG.SCORE_THRESHOLDS.RADIANT_HEAT_TEMP)) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.RADIANT_HEAT_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.RADIANT_HEAT_PENALTY}: Radiant heat impact (Direct sun at ${maxTempOverall}°C overall)\n`;
  }

  // 6. Darkness & Technical Risk
  const isStartingInDark = isNight || isNearSunset;
  const isOvernight = duration === 'overnight';
  
  if (isStartingInDark) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.DARK_START_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.DARK_START_PENALTY}: High risk: Starting in low light/night\n`;
  } else if (isOvernight) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.OVERNIGHT_DARK_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.OVERNIGHT_DARK_PENALTY}: Minor technical risk (Overnight darkness)\n`;
  }

  if (isLowVisibility) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.LOW_VISIBILITY_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.LOW_VISIBILITY_PENALTY}: Visibility hazard (Fog/Mist detected)\n`;
  }

  if ((isStartingInDark || isOvernight || isLowVisibility) && !hasHeadlamp) {
    missionScore -= CONFIG.SCORE_THRESHOLDS.NO_HEADLAMP_PENALTY;
    scoreExplanation += `• -${CONFIG.SCORE_THRESHOLDS.NO_HEADLAMP_PENALTY}: Critical: No headlamp for low-visibility mission\n`;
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
 * Helper to calculate hydration and nutrition based on activity and mission duration.
 */
function _calculateRequirements(p) {
  const { searchAct, duration, nutritionTemp, userWeight, dogWeight, dogComing } = p;
  const durHours = duration === 'quick' ? 3 : (duration === 'day' ? 8 : 24);
  const checklist = [];

  // Determine base rates from CONFIG
  let type = "low";
  if (searchAct.includes("run") || searchAct.includes("cycl")) type = "aerobic";
  else if (searchAct.includes("hike")) type = "standard";
  
  let { hWR, dWR, hCR, dCR } = CONFIG.HYDRATION_RATES[type];

  // Environmental multipliers
  if (nutritionTemp >= 28) { 
    hWR *= 1.6; 
    dWR *= 1.8; 
  } else if (nutritionTemp > 25) { 
    hWR *= 1.3; 
    dWR *= 1.5; 
  }

  const humanWater = (hWR * userWeight * durHours) / 1000;
  const humanCals = Math.round(hCR * userWeight * durHours);
  
  checklist.push({ name: `💧 Water (Human): ${humanWater.toFixed(1)}L`, weight: humanWater, consumable: true });
  checklist.push({ name: `🍎 Food (Human): ${humanCals.toLocaleString()} kcal`, weight: parseFloat((humanCals / 4000).toFixed(2)), consumable: true });

  if (dogComing && dogWeight > 0) {
    const dogWater = (dWR * dogWeight * durHours) / 1000;
    const dogCals = Math.round(dCR * dogWeight * durHours);
    checklist.push({ name: `🐾 Water (Dog): ${dogWater.toFixed(1)}L`, weight: dogWater, consumable: true });
    checklist.push({ name: `🦴 Food (Dog): ${dogCals.toLocaleString()} kcal`, weight: parseFloat((dogCals / 3500).toFixed(2)), consumable: true });
  }

  return { checklist };
}
