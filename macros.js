/**
 * GLOBAL ERROR HANDLER
 * Centralizes error parsing for consistent UI reporting across the application.
 */
const ErrorHandler = {
  format(e) {
    const stack = e.stack || "";
    // Extracts filename and line number from GAS stack trace string
    // Format example: "at getHazardAdvice (macros:1055:27)"
    const match = stack.match(/at\s+(?:[^\s]+\s+)?\(?([^:\s]+):(\d+)/);
    let fileName = e.fileName || (match ? match[1] : "macros");
    const lineNumber = e.lineNumber || (match ? match[2] : "Unknown");
    
    if (fileName && !fileName.includes('.')) fileName += ".gs";

    // Attempt to extract the failing function's source for the UI "Snippet" view
    let snippet = "";
    try {
      const fnMatch = stack.match(/at\s+([^\s\(\:]+)/);
      if (fnMatch && fnMatch[1]) {
        const fnName = fnMatch[1].split('.').pop();
        // Global functions are accessible via the global scope (this)
        const fn = (typeof this[fnName] === 'function') ? this[fnName] : null;
        if (fn) snippet = `// Source of: ${fnName}\n${fn.toString()}`;
      }
    } catch (err) { snippet = "// Code snippet lookup unavailable."; }

    return { 
      error: e.message || e.toString(),
      stack: stack, 
      fileName: fileName, 
      lineNumber: lineNumber,
      snippet: snippet
    }; 
  }
};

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
      throw new Error(data.message || "Invalid Key");
    }
  } catch (e) {
    return ErrorHandler.format(e);
  }
}

function getLocationLabel(cityInput) {
  if (typeof cityInput === "string") return cityInput || "Manual Location";
  return "Manual Location";
}

/** 
 * VIEW: Responsibility is purely HTML generation.
 */
const SituationReportView = {
  renderCard(text, type = 'info', title = '') {
    const titleHtml = title ? `<div class="advice-card-title">${title}</div>` : '';
    return `<div class="advice-card advice-${type}">${titleHtml}${text}</div>`;
  },

  renderBriefing(data) {
    const hr = '<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>';
    const title = `<div class="briefing-header">
      <span>📋 SITUATION REPORT</span>
      <span class="mission-score-badge ${data.score.pulseClass}" onclick="toggleScoreTooltip(event, this)" style="border-color: ${data.score.color}; color: ${data.score.color}; margin-left: auto;">
        ${data.score.alertIcon}🛡️ <b>Mission Score: ${data.score.value}/100</b>
        <div class="score-tooltip">${data.score.explanation}</div>
      </span>
    </div>`;

    return this.renderCard(data.sections.join(hr), `briefing briefing-${data.severityColor}`, title);
  },

  getThermalIcon(feel) {
    if (isNaN(feel)) return "";
    let icon = "", tip = "", sevClass = "";
    if (feel < 0) { icon = "🧊"; tip = `Freezing (${feel}°C)`; sevClass = "tooltip-red"; }
    else if (feel < 10) { icon = "❄️"; tip = `Cold (${feel}°C)`; sevClass = "tooltip-yellow"; }
    else if (feel >= 35) { icon = "🥵"; tip = `Extreme Heat (${feel}°C)`; sevClass = "tooltip-red"; }
    else if (feel >= 30) { icon = "🔥"; tip = `High Heat (${feel}°C)`; sevClass = "tooltip-yellow"; }
    return icon ? `<span class="has-tooltip" onclick="toggleCustomTooltip(event, this)">${icon}<div class="custom-tooltip ${sevClass}">${tip}</div></span>` : "";
  },

  renderDashboardHeader(weatherObj, weatherMode, cityInput) {
    const updatedText = (weatherObj && weatherObj.lastUpdated) ? `Updated: ${weatherObj.lastUpdated}` : "";
    const refreshIcon = (weatherObj && !weatherObj.isManual) ? 
      ` <span onclick="event.stopPropagation(); process(true)" style="cursor: pointer; color: var(--accent); font-weight: bold;" title="Refresh Forecast">🔄</span>` : "";
    
    return `<div><small style="opacity: 0.7; cursor: pointer;" onclick="showDebugJson()" title="View Raw JSON Data">${updatedText}${refreshIcon}</small></div>`;
  },

  renderMissionPlan(act, durationLabel, userWeight, dogComing, dogWeight, startDayInfo, intensityIcon) {
    const capitalizedDur = durationLabel.charAt(0).toUpperCase() + durationLabel.slice(1);
    return `<b>📋 MISSION PLAN</b><br>` +
      `&nbsp;&nbsp;&nbsp;${startDayInfo.icon} <b>Start:</b> ${startDayInfo.name}<br>` +
      `&nbsp;&nbsp;&nbsp;${intensityIcon} <b>${act.charAt(0).toUpperCase() + act.slice(1)}</b> (${capitalizedDur})<br>` +
      `&nbsp;&nbsp;&nbsp;👥 <b>Crew:</b> 👤 <b>${userWeight}kg</b>` + (dogComing ? ` + 🐾 <b>${dogWeight}kg</b> dog` : "");
  },

  renderPulse(current, nextChangeText, isNight, modeLabel) {
    const emoji = this.getWeatherEmoji(current.condition, isNight);
    return `<div style="display: flex; justify-content: space-between; align-items: center;">` +
      `<b>📡 NOWCASTING</b>` +
      `<small style="opacity: 0.6; cursor: pointer;" onclick="showDebugJson()">${modeLabel}</small>` +
      `</div>` +
      `&nbsp;&nbsp;&nbsp;<b>${current.temp}º</b> • ${emoji} ${current.condition}<br>` +
      `&nbsp;&nbsp;&nbsp;<small style="opacity:0.8;">⏳ Next Change: ${nextChangeText}</small>`;
  },

  getWeatherEmoji(c, isNight = false) {
    if (!c) return isNight ? '🌙' : '🌡️';
    const cond = c.toLowerCase();
    if (cond.includes('rain') || cond.includes('drizzle')) return '🌧️';
    if (cond.includes('cloud')) return '☁️';
    if (cond.includes('clear') || cond.includes('sun')) return isNight ? '🌙' : '☀️';
    if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) return '🌫️';
    return isNight ? '🌙' : '🌡️';
  },

  getUVNarrative(uvi) {
    const val = parseInt(uvi) || 0;
    const risk = val >= 11 ? "extreme" : (val >= 8 ? "very high" : (val >= 6 ? "high" : (val >= 3 ? "moderate" : "low")));
    const icon = val >= 6 ? "⚠️ ☀️" : "☀️";
    const color = val >= 8 ? "#ff4d4d" : (val >= 6 ? "#e67e22" : (val >= 3 ? "#f1c40f" : "#4ade80"));
    const spf = val >= 11 ? "50+" : (val >= 8 ? "50" : (val >= 6 ? "30-50" : "30"));
    const line = val >= 3 ? `, with <b>${risk} UV exposure</b> ${icon}` : "";
    return { val, risk, icon, color, spf, line };
  },

  renderTimeline(hazardsByDate, dateLabels, terrainInfo) {
    let timeline = "<b>⚠️ HAZARD TIMELINE (Trip Windows)</b>";

    dateLabels.forEach((date, i) => {
      const hazards = hazardsByDate[date] || [];
      const rangeTxt = terrainInfo.ranges[date] || "";
      
      timeline += (i === 0 ? "<br>" : "<br><br>") + `<span style="font-size:0.85em; opacity:0.7; font-weight:bold;">${date.toUpperCase()}</span>${rangeTxt}`;
      
      hazards.forEach(ev => {
        const isTechnical = ev.label.includes("Peak") || (ev.label.includes("Window") && ev.label !== "Night Window");
        const labelSuffix = isTechnical ? "" : ` — <i style="opacity:0.8;">${ev.label}</i>`;
        timeline += `<br>&nbsp;&nbsp;&nbsp;<b style="color: ${ev.sev.color}">${ev.time}</b>: ${ev.sev.reason}${labelSuffix}`;
      });
      
      if (i === 0 && terrainInfo.hasHazard) {
        timeline += `<br>&nbsp;&nbsp;&nbsp;Terrain: <span style="color: ${terrainInfo.color}">${terrainInfo.icon} <b>${terrainInfo.label}</b> (${terrainInfo.reason})</span>`;
      }

      if (hazards.length === 0 && !(i === 0 && terrainInfo.hasHazard)) {
        timeline += `<br>&nbsp;&nbsp;&nbsp;<small style="opacity:0.5;">🌬️ No significant weather hazards detected.</small>`;
      }
    });
    return timeline;
  },

  getWeatherSeverity(slot, isHighIntensity) {
    if (!slot) return { severity: 0, reason: "", color: "" };
    const t = parseInt(slot.temp);
    const f = parseInt(slot.feel);
    const w = parseInt(slot.wind);
    const g = slot.gust ? parseInt(slot.gust) : 0;
    const r = parseInt(slot.rain);

    if (w >= 30 || g >= 40 || r >= 40 || t >= 35 || t < 0 || f < -2) {
      let reason = (r >= 40 ? `(⛈️ Heavy Rain (${r}%))` : (g >= 40 ? `🚩 Gusts (${g} km/h)` : (w >= 30 ? `🚩 Wind (${w} km/h)` : (t >= 35 ? `🥵 Heat (${t}º)` : (t < 0 ? `🧊 Freezing (${t}º)` : `🥶 Wind Chill (${f}º)`)))));
      return { severity: 2, reason, color: '#ff7675' };
    }
    if (w >= 15 || r >= 20 || t < 10 || f < 7 || (isHighIntensity ? t >= 25 : t >= 30)) {
      let reason = (r >= 20 ? `(🌧️ Rain (${r}%))` : (w >= 15 ? `💨 Breezy (${w} km/h)` : (f < 7 ? `🥶 Wind Chill (${f}º)` : (t < 10 ? `❄️ Cold (${t}º)` : `🔥 Heat (${t}º)`))));
      return { severity: 1, reason, color: '#f1c40f' };
    }
    return { severity: 0, reason: "", color: "" };
  },

  renderVisibility(data) {
    const { icon, title, color, detail } = data;
    let html = `👁️ <b>VISIBILITY:</b> <b class="vis-alert-pulse" style="color: ${color}">${icon} ${title}</b>`;
    html += `<br>&nbsp;&nbsp;&nbsp;┗ <span style="color: ${color}; opacity: 0.9; font-style: italic;">${detail}</span>`;
    return html;
  },

  renderGearLogistics(data) {
    const { clothing, advice, gearRange, minTemp, sleepTxt } = data;
    return `<b>🛡️ GEAR & TACTICS</b><br>` +
      `&nbsp;&nbsp;&nbsp;🧥 <b>Clothing:</b> ${clothing}<br>` +
      `&nbsp;&nbsp;&nbsp;⚡ <b>Advice:</b> ${advice}<br>` +
      `&nbsp;&nbsp;&nbsp;🚀 <b>Setup:</b> <b>${gearRange}</b> gear <i style="opacity: 0.75; font-size: 0.9em;">(optimized for <b>${minTemp}º</b> min. chill)</i>${sleepTxt}<br>` +
      `<div style="margin-top:6px; opacity:0.6; font-size:0.85em; font-style: italic;">Gear and hydration below are dynamically calculated for this mission.</div>`;
  }
};

/**
 * PRESENTER: Responsibility is coordinating data logic.
 */
const SituationReportPresenter = {
  prepare(weatherObj, duration, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput, clothingObj) {
    const startIdx = parseInt(startDate) || 0;
    const check = _getWeatherCheckSlot(weatherObj, duration, startIdx);
    const act = activity.toLowerCase();
    const isHighIntensity = act.includes("running") || act.includes("cycling");

    // 1. Data Processing
    const { hazardSlot, hazardEvents, maxWeatherSeverity, filteredSlots } = this._scanHazards(weatherObj, check, duration, startIdx, isHighIntensity);
    
    const isLowVisibility = (check.condition || "").toLowerCase().includes("fog");
    const currentTime = (weatherObj && weatherObj.dt) || (Date.now() / 1000);
    const sunsetTime = (weatherObj && weatherObj.sunsetRaw) || 0;
    const isNight = weatherObj && !weatherObj.isManual && startIdx === 0 && (currentTime > sunsetTime || currentTime < (weatherObj.sunriseRaw || 0));

    const score = calculateMissionScore({
       isHighIntensity, weatherObj, duration, startDate, check, isNight, hasHeadlamp, isLowVisibility, filteredSlots 
    });
    
    const startDayInfo = getMissionDayLabel(startIdx);

    // 2. Prep Timeline Data
    const dateLabels = [weatherObj.days[startIdx].dateLabel];
    if (duration === 'overnight' && weatherObj.days[startIdx + 1]) dateLabels.push(weatherObj.days[startIdx + 1].dateLabel);
    
    const hazardsByDate = {};
    hazardEvents.forEach(ev => {
      if (!hazardsByDate[ev.dateLabel]) hazardsByDate[ev.dateLabel] = [];
      hazardsByDate[ev.dateLabel].push(ev);
    });

    const terrainInfo = {
      hasHazard: weatherObj?.recentRain || (parseInt(hazardSlot.rain) > 40),
      label: act.includes("cycl") ? "Slippery Tarmac" : "Muddy Trails",
      icon: weatherObj?.recentRain ? "🪵" : "🌧️",
      reason: weatherObj?.recentRain ? "Recent rain detected" : "High probability rain",
      color: weatherObj?.recentRain ? "#ff7675" : "#f1c40f",
      ranges: dateLabels.reduce((acc, label) => {
        const day = weatherObj.days.find(d => d.dateLabel === label);
        acc[label] = day ? ` — <span style="font-weight:normal; opacity:0.8;">📈 ${day.peak.temp}º / 📉 ${day.cold.temp}º</span>` : "";
        return acc;
      }, {})
    };

    // 3. Prep Gear Tactics Data
    const rainProb = Math.max(parseInt(hazardSlot.rain || 0), parseInt(check.rain || 0));
    const gearLogistics = {
      clothing: rainProb > 40 ? "<b>Full Waterproof Shell</b> required." : (targetTemp > 30 ? "<b>Sun Hoodie + Light Breathable</b> layers." : "Standard layers."),
      advice: rainProb > 70 ? "High intensity rain cells. Ensure dry storage." : (rainProb > 40 ? "Consistent rain likely. Monitor for heavy bursts." : "No immediate tactical adjustments needed."),
      gearRange,
      minTemp: targetTemp,
      sleepTxt: duration === 'overnight' ? ` with <b>${sleepMode}</b> sleep loadout` : ""
    };

    // 4. Assemble View sections
    const sections = [
      SituationReportView.renderDashboardHeader(weatherObj, weatherMode, cityInput),
      SituationReportView.renderMissionPlan(activity, duration, userWeight, dogComing, dogWeight, startDayInfo, isHighIntensity ? "🏃" : "🥾"),
      this._preparePulse(weatherObj, isNight, weatherMode),
      SituationReportView.renderTimeline(hazardsByDate, dateLabels, terrainInfo),
      this._prepareVisibility(weatherObj, startIdx, duration, isNight, isLowVisibility, hasHeadlamp),
      SituationReportView.renderGearLogistics(gearLogistics)
    ].filter(s => !!s);

    // SOLID: Pass a structured mission context to the advice engine
    const advice = getHazardAdvice({ 
      check, 
      weatherObj, 
      isHighIntensity, 
      dogComing, 
      duration, 
      isNight, 
      missionScore: score.missionScore, 
      startIdx, 
      targetTemp, 
      hasHeadlamp 
    });

    return {
      briefing: { score, severityColor: maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green"), sections },
      advice: advice
    };
  },

  _preparePulse(weatherObj, isNight, weatherMode) {
    if (!weatherObj) return "";
    
    let modeLabel = "🛠️ Manual Entry";
    if (!weatherObj.isManual) {
      modeLabel = weatherMode === 'mock' ? "🧪 Mock Forecast" : "📡 Live Forecast";
    }

    if (weatherObj.isManual) {
      return `<div style="display: flex; justify-content: space-between; align-items: center;"><b>📡 NOWCASTING</b><small style="opacity: 0.6;">${modeLabel}</small></div>&nbsp;&nbsp;&nbsp;<small style="opacity: 0.5;">Dynamic updates disabled.</small>`;
    }

    const current = weatherObj.current;
    let nextChangeText = "Conditions stable.";
    if (weatherObj.days?.[0]?.hourly) {
      const next = weatherObj.days[0].hourly.find(h => parseInt(h.slot.rain || 0) >= 40 || h.slot.condition !== current.condition);
      if (next) {
        const mins = Math.round((next.dt - (Date.now()/1000)) / 60);
        nextChangeText = `${SituationReportView.getWeatherEmoji(next.slot.condition)} ${next.slot.condition} in ${mins}m (@${next.time})`;
      }
    }
    return SituationReportView.renderPulse(current, nextChangeText, isNight, modeLabel);
  },

  _prepareVisibility(weatherObj, startIdx, duration, isNight, isLowVisibility, hasHeadlamp) {
    if (!weatherObj || weatherObj.isManual) return "";
    const currentTime = (weatherObj.dt) || (Date.now() / 1000);
    const sunsetTime = (weatherObj.sunsetRaw) || 0;
    const minsToSunset = Math.round((sunsetTime - currentTime) / 60);
    const isNearSunset = startIdx === 0 && duration !== 'overnight' && minsToSunset > 0 && minsToSunset < 90;

    if (!isNight && !isNearSunset && !isLowVisibility) return "";

    const data = {
      icon: isLowVisibility ? "🌫️" : (isNight ? "🌙" : "🌇"),
      title: isLowVisibility ? "VISIBILITY HAZARD" : (isNight ? "NIGHT MISSION" : "SUNSET ALERT"),
      color: isNight ? "#9b59b6" : (isNearSunset ? "#f39c12" : "#a29bfe"),
      detail: isNight ? "Ambient light is zero. High-lumen output required." : 
              (isNearSunset ? `Sunset in ${minsToSunset}m. Light dropping rapidly.` : "Fog reduces contrast. Keep crew in sight.")
    };
    return SituationReportView.renderVisibility(data);
  },

  _scanHazards(weatherObj, check, duration, startIdx, isHighIntensity) {
    let hazardSlot = check;
    let hazardEvents = [];
    let maxWeatherSeverity = SituationReportView.getWeatherSeverity(check, isHighIntensity).severity;
    let filteredSlots = [check];
    
    if (weatherObj && weatherObj.days && weatherObj.days[startIdx]) {
      const scanSlots = [];
      const d1 = weatherObj.days[startIdx];
      
      if (duration !== 'quick') scanSlots.push({ slot: d1.peak, label: "Day 1 Peak", time: d1.peakTime, dateLabel: d1.dateLabel });
      
      if (d1.hourly) {
        const hourlyLimit = (duration === 'quick') ? 3 : 99;
        d1.hourly.filter(h => h.delta <= hourlyLimit).forEach(h => scanSlots.push({ slot: h.slot, label: `+${h.delta}h Window`, time: h.time, dt: h.dt, dateLabel: d1.dateLabel }));
      }

      if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
        const d2 = weatherObj.days[startIdx + 1];
        scanSlots.push({ slot: d2.cold, label: "Night Window", time: d2.coldTime, dateLabel: d2.dateLabel });
        scanSlots.push({ slot: d2.peak, label: "Day 2 Peak", time: d2.peakTime, dateLabel: d2.dateLabel });
      }

      scanSlots.forEach(item => {
        if (!item.slot) return; // Skip undefined slots to prevent logic crashes
        filteredSlots.push(item.slot);
        const sevObj = SituationReportView.getWeatherSeverity(item.slot, isHighIntensity);
        const sev = sevObj.severity;
        if (sev > 0 && !hazardEvents.some(e => e.time === item.time)) {
          hazardEvents.push({ time: item.time, label: item.label, sev: sevObj, slot: item.slot, dateLabel: item.dateLabel });
        }
        if (sev > maxWeatherSeverity) maxWeatherSeverity = sev;
      });
    }
    return { hazardSlot, hazardEvents, maxWeatherSeverity, filteredSlots };
  }
};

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

    return { status: `Successfully imported ${rows.length} items into 'Master Gear'. Units normalized to KG.` };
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

    return { status: `Successfully loaded ${rows.length} items into 'Master Gear'.` };
  } catch (e) {
    return ErrorHandler.format(e);
  }
}

/**
 * REPOSITORY: Handles all Spreadsheet data access.
 * Decouples business logic from the Google SpreadsheetApp global service.
 */
class GearRepository {
  constructor(spreadsheet = SpreadsheetApp.getActiveSpreadsheet()) {
    this.ss = spreadsheet;
  }

  getClothingValues() {
    return this._getValues(CONFIG.SHEETS.CLOTHING);
  }

  getSleepValues() {
    return this._getValues(CONFIG.SHEETS.SLEEP);
  }

  _getValues(sheetName) {
    const sheet = this.ss.getSheetByName(sheetName);
    if (!sheet) throw new Error(`Sheet "${sheetName}" not found. Please check CONFIG.`);
    return sheet.getDataRange().getValues();
  }
}

/**
 * SERVICE: Handles mission state persistence.
 */
const SessionService = {
  saveParams(params) {
    try {
      PropertiesService.getUserProperties().setProperty('LAST_MISSION_STATE', JSON.stringify(params));
    } catch (e) { console.error("Session save params failed", e); }
  },
  saveResult(result) {
    try {
      PropertiesService.getUserProperties().setProperty('LAST_RESULT', JSON.stringify(result));
    } catch (e) { console.error("Session save result failed", e); }
  },
  clear() {
    PropertiesService.getUserProperties().deleteProperty('LAST_MISSION_STATE');
    PropertiesService.getUserProperties().deleteProperty('LAST_RESULT');
  }
};

/**
 * ORCHESTRATOR: Main entry point for gear calculation.
 */
function getGearData(activity, manualTemp, cityInput, weatherMode, sleepMode = "none", duration, dogComing, userWeight, dogWeight, forceRefresh = false, startDate = "0") {
  try {
    const params = { activity, manualTemp, cityInput, sleepMode, duration, dogComing, userWeight, dogWeight, startDate, weatherMode };
    SessionService.saveParams(params);

    const repo = new GearRepository();
    const planner = new MissionPlanner(repo);
    const result = planner.plan(params, forceRefresh);

    SessionService.saveResult(result);
    return result;
  } catch(e) {
    return ErrorHandler.format(e);
  }
}

/**
 * CORE DOMAIN SERVICE: Handles the logic of planning a mission.
 */
class MissionPlanner {
  constructor(repo) {
    this.repo = repo;
  }

  plan(params, forceRefresh) {
    const { activity, manualTemp, cityInput, weatherMode, sleepMode, duration, dogComing, userWeight, dogWeight, startDate } = params;
    const startIdx = parseInt(startDate) || 0;
    
    // 1. Weather Logic
    const weather = WeatherInteractor.getWeatherData(cityInput, forceRefresh, weatherMode, duration, startIdx, manualTemp);
    let targetTemp = 0, context = "Manual", gearRange = (weatherMode === 'manual') ? manualTemp : ">18º";

    if (weather?.missionSlots?.length > 0) {
      targetTemp = Math.min(...weather.missionSlots.map(s => parseInt(s.feel)));
      context = weather.isManual ? "Manual" : (startIdx === 0 ? "Today's Min" : "Mission Min");
      if (weatherMode !== 'manual') {
        const match = CONFIG.THRESHOLDS.find(t => targetTemp <= t.max);
        gearRange = match ? match.label : ">18º";
      }
    }

    // 2. Base Result Structure
    const actLower = activity.toLowerCase();
    const isHighIntensity = actLower.includes("running") || actLower.includes("cycling");
    const result = {
      ...params, tempUsed: targetTemp, weather, clothing: {}, dog: { active: "-", sleep: "-" }, sleep: {},
      recentRain: weather?.recentRain ?? false, autoDetectedRain: weather?.autoDetectedRain ?? false,
      timestamp: Date.now(), locationLabel: weather ? "" : getLocationLabel(cityInput)
    };

    // 3. Gear Calculation
    const searchTmp = gearRange.replace(/\s+/g, '').toLowerCase();
    const clothRes = _fetchClothingGear(this.repo, actLower, searchTmp);
    result.clothing = clothRes.clothing;
    result.dog.active = clothRes.dogActive;

    if (sleepMode !== "none" && duration === 'overnight') {
      const sleepRes = _fetchSleepGear(this.repo, sleepMode, searchTmp);
      result.sleep = sleepRes.sleep;
      result.dog.sleep = sleepRes.dogSleep;
    }

    const baseGearString = JSON.stringify(result).toLowerCase();
    const extras = _determineWeatherBasedExtras(weather, targetTemp, baseGearString);
    result.clothing.extra = extras.clothing;
    result.dog.extra = extras.dog;

    // 4. View Preparation
    const hasHeadlamp = baseGearString.includes("headlamp") || CONFIG.BASE_GEAR.some(g => g.name.toLowerCase().includes("headlamp"));
    const reportData = SituationReportPresenter.prepare(weather, duration, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput, result.clothing);

    result.briefingHtml = SituationReportView.renderBriefing(reportData.briefing);
    result.adviceHtml = `<div class="advice-container">${reportData.advice.map(a => SituationReportView.renderCard(a.text, a.type, a.title)).join("")}</div>`;

    // 5. Checklist & Weight
    const nutritionTemp = weather && weather.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.temp))) : (targetTemp || 0);
    const nutrition = _calculateRequirements({ searchAct: actLower, duration, nutritionTemp, userWeight, dogWeight, dogComing });
    
    const uniqueList = _compileFinalGearList(result, nutrition, weather, duration);
    result.totalList = uniqueList;
    result.weight = uniqueList.reduce((acc, item) => acc + item.weight, 0).toFixed(2);
    
    return result;
  }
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

function _buildMissionPlanSection(act, duration, userWeight, dogComing, dogWeight, startIdx, intensityIcon, durLabel) {
  const capitalizedDurLabel = durLabel.charAt(0).toUpperCase() + durLabel.slice(1);
  const missionStartDayInfo = getMissionDayLabel(startIdx);
  return `<b>📋 MISSION PLAN</b><br>` +
    `&nbsp;&nbsp;&nbsp;${missionStartDayInfo.icon} <b>Start:</b> ${missionStartDayInfo.name}<br>` +
    `&nbsp;&nbsp;&nbsp;${intensityIcon} <b>${act.charAt(0).toUpperCase() + act.slice(1)}</b> (${capitalizedDurLabel})<br>` +
    `&nbsp;&nbsp;&nbsp;👥 <b>Crew:</b> 👤 <b>${userWeight}kg</b>` + (dogComing ? ` + 🐾 <b>${dogWeight}kg</b> dog` : "");
}

/**
 * Refactored Mission Dashboard Helpers
 */

function _buildDashboardHeader(weatherObj, weatherMode, cityInput) {
  let modeLabel = "🛠️ Manual Mode";
  if (weatherObj && !weatherObj.isManual) {
    modeLabel = weatherMode === 'mock' ? "🧪 Mock Forecast" : "📡 Live Forecast";
  }
  const updated = (weatherObj && weatherObj.lastUpdated) ? `Updated: ${weatherObj.lastUpdated} • ` : "";
  
  return `<div>` +
    `<small style="opacity: 0.7;">${updated}${modeLabel}</small>` +
    `</div>`;
}

function _buildPulseSection(weatherObj, isNight) {
  if (!weatherObj || weatherObj.isManual) return "";
  const current = weatherObj.current;
  const emoji = WeatherInteractor.getEmoji(current.condition, isNight);
  
  let nextChangeText = "Conditions stable for the next few hours.";
  if (weatherObj.days && weatherObj.days[0] && weatherObj.days[0].hourly) {
    const currentRain = parseInt(current.rain || 0);
    const nextSignificant = weatherObj.days[0].hourly.find(h => {
      const hRain = parseInt(h.slot.rain || 0);
      return (currentRain < 40 && hRain >= 40) || (currentRain >= 40 && hRain < 15) || h.slot.condition !== current.condition;
    });
    
    if (nextSignificant) {
      const changeEmoji = WeatherInteractor.getEmoji(nextSignificant.slot.condition, false);
      const mins = Math.round((nextSignificant.dt - (Date.now()/1000)) / 60);
      const inText = mins > 0 ? `in ${mins} mins ` : "";
      nextChangeText = `${changeEmoji} ${nextSignificant.slot.condition} starts ${inText}(@${nextSignificant.time})`;
    }
  }

  return `<b>📡 NOWCASTING</b><br>` +
    `&nbsp;&nbsp;&nbsp;<b>${current.temp}º</b> • ${emoji} ${current.condition}<br>` +
    `&nbsp;&nbsp;&nbsp;<small style="opacity:0.8;">⏳ Next Change: ${nextChangeText}</small>`;
}

function _buildTimelineSection(weatherObj, hazardEvents, recentRain, predictsRain, activity, startIdx, duration) {
  if (!weatherObj || weatherObj.isManual) return "";
  let timeline = "<b>⚠️ HAZARD TIMELINE (Trip Windows)</b>";

  // Identify dates to show based on mission duration
  const dateLabels = [weatherObj.days[startIdx].dateLabel];
  if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
    dateLabels.push(weatherObj.days[startIdx + 1].dateLabel);
  }

  const hazardsByDate = {};
  hazardEvents.forEach(ev => {
    const date = ev.dateLabel || "Window";
    if (!hazardsByDate[date]) hazardsByDate[date] = [];
    hazardsByDate[date].push(ev);
  });

  const isCycling = activity.toLowerCase().includes("cycl");
  const terrainIcon = recentRain ? "🪵" : "🌧️";
  const terrainLabel = isCycling ? "Slippery Tarmac" : "Muddy Trails";

  dateLabels.forEach((date, i) => {
    const dayData = weatherObj.days.find(d => d.dateLabel === date);
    const rangeTxt = dayData ? ` — <span style="font-weight:normal; opacity:0.8;">📈 ${dayData.peak.temp}º / 📉 ${dayData.cold.temp}º</span>` : "";
    
    timeline += (i === 0 ? "<br>" : "<br><br>") + `<span style="font-size:0.85em; opacity:0.7; font-weight:bold;">${date.toUpperCase()}</span>${rangeTxt}`;
    
    const dayHazards = hazardsByDate[date] || [];
    dayHazards.forEach(ev => {
      // Suppress technical labels like "Day 1 Peak" or generic windows as they are redundant 
      // given the date header and specific timestamp.
      const isTechnical = ev.label.includes("Peak") || (ev.label.includes("Window") && ev.label !== "Night Window");
      const labelSuffix = isTechnical ? "" : ` — <i style="opacity:0.8;">${ev.label}</i>`;
      timeline += `<br>&nbsp;&nbsp;&nbsp;<b style="color: ${ev.sev.color}">${ev.time}</b>: ${ev.sev.reason}${labelSuffix}`;
    });
    
    const currentDayLabel = weatherObj.days[startIdx].dateLabel;
    if (date === currentDayLabel && (recentRain || predictsRain)) {
       const terrainColor = recentRain ? "#ff7675" : "#f1c40f"; // Red for confirmed hazard, Yellow for predicted risk
       const reason = recentRain ? "Recent rain detected" : "High probability rain";
       timeline += `<br>&nbsp;&nbsp;&nbsp;Terrain: <span style="color: ${terrainColor}">${terrainIcon} <b>${terrainLabel}</b> (${reason})</span>`;
    }

    if (dayHazards.length === 0 && !(date === currentDayLabel && (recentRain || predictsRain))) {
       timeline += `<br>&nbsp;&nbsp;&nbsp;<small style="opacity:0.5;">🌬️ No significant weather hazards detected.</small>`;
    }
  });

  return timeline;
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
 * Now includes integrated Tactical Prep logic.
 */
function _buildGearAndLogisticsSection(gearRange, sleepTxt, minTemp, hazardSlot, check, clothingObj) {
  let clothing = "Standard layers recommended.";
  let advice = "No immediate tactical adjustments needed.";
  const rain = Math.max(parseInt(hazardSlot.rain || 0), parseInt(check.rain || 0));
  const temp = parseInt(hazardSlot.temp || 0);
  const wind = parseInt(hazardSlot.wind || 0);

  if (rain > 40) {
    clothing = "<b>Full Waterproof Shell</b> required.";
    advice = rain > 70 ? "High intensity rain cells. Ensure dry storage." : "Consistent rain likely. Monitor for heavy bursts.";
  } else if (temp > 30) {
    clothing = "<b>Sun Hoodie + Light Breathable</b> layers.";
    advice = "Prioritize hydration. Avoid max efforts during peak heat.";
  } else if (temp < 10) {
    clothing = "<b>Thermal Base + Insulated Mid</b> layer.";
    advice = "Body cools fast during stops. Pack extra gloves.";
  }

  if (wind > 25) {
    clothing = (clothing === "Standard layers recommended.") ? "" : clothing;
    clothing += (clothing ? " + " : "") + "<b>Hard-shell wind blocker</b>.";
    advice += " High resistance and gust risk.";
  }

  return `<b>🛡️ GEAR & TACTICS</b><br>` +
    `&nbsp;&nbsp;&nbsp;🧥 <b>Clothing:</b> ${clothing}<br>` +
    `&nbsp;&nbsp;&nbsp;⚡ <b>Advice:</b> ${advice}<br>` +
    `&nbsp;&nbsp;&nbsp;🚀 <b>Setup:</b> <b>${gearRange}</b> gear <i style="opacity: 0.75; font-size: 0.9em;">(optimized for <b>${minTemp}º</b> min. chill)</i>${sleepTxt}<br>` +
    `<div style="margin-top:6px; opacity:0.6; font-size:0.85em; font-style: italic;">Gear and hydration below are dynamically calculated for this mission.</div>`;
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

function getAdvice(weatherObj, duration, targetTemp, weatherMode, activity, dogComing, tempUsedText, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate = "0", cityInput, clothingObj) {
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

  // 4. Determine Briefing Color and Status Emoji
  // 5. Prepare common briefing variables
  const intensityIcon = act.includes("running") ? "🏃" : (act.includes("cycling") ? "🚴" : "🥾");
  const durationTxt = duration === 'quick' ? 'Quick Out' : (duration === 'day' ? 'Full Day' : 'Overnight');
  const durLabel = duration === 'quick' ? 'quick out (2-3h)' : durationTxt.toLowerCase();
  const isStaticDog = (act.includes("cycling") && dogComing);
  const windIcon = "💨";
  const sleepTxt = (duration === 'overnight') ? ` with <b>${sleepMode}</b> sleep loadout` : "";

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

  // 1. DYNAMIC HAZARD SCANNING (Pre-calculating to inform the Status area)
  let hazardSlot = check;
  let hazardLabel = (startIdx === 0 && duration === 'quick') ? "Now" : "Start";
  let hazardTime = (startIdx === 0 && duration === 'quick') ? (weatherObj ? weatherObj.lastUpdated : "") : (weatherObj && weatherObj.days && weatherObj.days[startIdx] ? weatherObj.days[startIdx].startTime : "");
  
  let hazardEvents = [];
  const startSev = WeatherInteractor.getWeatherSeverity(check, isHighIntensity);
  if (startSev.severity > 0) {
    hazardEvents.push({ time: hazardTime, label: hazardLabel, sev: startSev, slot: check, dateLabel: (weatherObj && weatherObj.days[startIdx] ? weatherObj.days[startIdx].dateLabel : "Today") });
  }
  
  const filteredSlots = [check];
  let predictsRain = parseInt(check.rain) > 40;
  let currentMaxSev = startSev.severity;

  if (weatherObj && weatherObj.days && weatherObj.days[startIdx]) {
    const scanSlots = [];
    const d1 = weatherObj.days[startIdx];
    
    // Only evaluate whole-day Peak/Cold if the mission is not a "Quick Out"
    if (duration !== 'quick') {
      scanSlots.push({ slot: d1.peak, label: "Day 1 Peak", time: d1.peakTime, dateLabel: d1.dateLabel });
    }
    
    if (d1.hourly) {
      const hourlyLimit = (duration === 'quick') ? 3 : 99;
      d1.hourly
        .filter(h => h.delta <= hourlyLimit)
        .forEach(h => scanSlots.push({ slot: h.slot, label: `+${h.delta}h Window`, time: h.time, dt: h.dt, dateLabel: d1.dateLabel }));
    }

    if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
      const d2 = weatherObj.days[startIdx + 1];
      scanSlots.push({ slot: d2.cold, label: "Night Window", time: d2.coldTime, dateLabel: d2.dateLabel });
      scanSlots.push({ slot: d2.peak, label: "Day 2 Peak", time: d2.peakTime, dateLabel: d2.dateLabel });
    }

    scanSlots.forEach(item => {
      filteredSlots.push(item.slot);
      const sevObj = WeatherInteractor.getWeatherSeverity(item.slot, isHighIntensity);
      const sev = sevObj.severity;
      if (parseInt(item.slot.rain) > 40) predictsRain = true;

      if (sev > 0 && !hazardEvents.some(e => e.time === item.time)) {
        hazardEvents.push({ time: item.time, label: item.label, sev: sevObj, slot: item.slot, dateLabel: item.dateLabel });
      }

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

  // 2. CALCULATE MISSION SCORE (Using filtered slots from scan)
  const scoreData = calculateMissionScore({
    isHighIntensity, weatherObj, duration, startDate,
    statusEmoji: "🟢", check, isSunny, isNight, isNearSunset, hasHeadlamp, isLowVisibility,
    filteredSlots: filteredSlots
  });
  const { missionScore, scoreExplanation, scoreColor, maxWeatherSeverity } = scoreData;
  const scoreAlertIcon = missionScore < 40 ? "⚠️ " : "";
  const scorePulseClass = missionScore < 40 ? "vis-alert-pulse" : "";
  const briefingColor = maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green");

  // 3. GENERATE HAZARD ADVICE (Using calculated missionScore)
  const isDropping = (weatherObj && weatherObj.current && weatherObj.days[startIdx] && weatherObj.days[startIdx].cold) ? (parseInt(weatherObj.current.temp) > parseInt(weatherObj.days[startIdx].cold.temp)) : false;
  const hazardAdvice = getHazardAdvice({
    check, weatherObj, isSunny, isHighIntensity, dogComing, duration, isNight, missionScore,
    conditionLower, isStaticDog, act, isLowVisibility, humidity: check.humidity,
    isDropping, minsToSunset, hasHeadlamp, sunsetTime, sunriseTime, currentTime, startIdx,
    targetTemp, userWeight, dogWeight, sleepMode, gearRange, tempUsedText, uv
  });

  // DASHBOARD ASSEMBLY
  let briefingLines = [];
  const hr = '<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>';

  briefingLines.push(_buildDashboardHeader(weatherObj, weatherMode, cityInput));
  briefingLines.push(_buildMissionPlanSection(act, duration, userWeight, dogComing, dogWeight, startIdx, intensityIcon, durLabel));
  briefingLines.push(_buildPulseSection(weatherObj, isNight));
  briefingLines.push(_buildTimelineSection(weatherObj, hazardEvents, weatherObj ? weatherObj.recentRain : false, predictsRain, act, startIdx, duration));

  if (weatherObj && (isNight || isNearSunset || isLowVisibility)) {
    briefingLines.push(_buildVisibilitySection(isNight, isNearSunset, isLowVisibility, minsToSunset));
  }

  briefingLines.push(_buildGearAndLogisticsSection(gearRange, sleepTxt, targetTemp, hazardSlot, check, clothingObj));

  const missionBriefing = briefingLines.filter(line => line !== "").join(hr);
  const finalBriefingColor = maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green");
  const briefingTitle = `<div class="briefing-header"><span>📋 SITUATION REPORT</span><span class="mission-score-badge ${scorePulseClass}" onclick="toggleScoreTooltip(event, this)" style="border-color: ${scoreColor}; color: ${scoreColor}; margin-left: auto;">${scoreAlertIcon}🛡️ <b>Mission Score: ${missionScore}/100</b><div class="score-tooltip">${scoreExplanation}</div></span></div>`;

  // Add the Tip at the end of the advice container
  hazardAdvice.push(wrapAdv(getRandomULTip().replace('🚀 **UL TIP**: ', ''), 'tip', '🚀 ROCKET TIP'));

  return {
    status: "", // Content integrated into briefing
    briefing: wrapAdv(missionBriefing, `briefing briefing-${finalBriefingColor}`, briefingTitle),
    advice: `<div class="advice-container">${hazardAdvice.join("")}</div>`
  };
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

  // Technical Sunset Check
  const missionMins = duration === 'quick' ? 180 : (duration === 'day' ? 480 : 0);
  if (startIdx === 0 && missionMins > 0 && sunsetTime > 0) {
    const minsAtEnd = minsToSunset - missionMins;
    if (Math.abs(minsAtEnd) <= 30) {
      const timingStr = minsAtEnd >= 0 ? "just before" : "shortly after";
      adv.push(wrapAdv(`Mission ends ${timingStr} sunset (${Math.round(Math.abs(minsAtEnd))}m margin). Usable light will fail during your final push.`, "warning", "🌇 TECHNICAL SUNSET"));
    }
  }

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
    statusEmoji, check, isSunny, isNight, isNearSunset, hasHeadlamp, isLowVisibility, filteredSlots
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

  const slotsToScan = filteredSlots || (weatherObj ? weatherObj.missionSlots : []) || [];

  if (slotsToScan.length > 0) {
    slotsToScan.forEach(slot => {
      if (!slot) return;
      const t = parseInt(slot.temp);
      const f = parseInt(slot.feel);
      const w = parseInt(slot.wind);
      const r = parseInt(slot.rain);
      const u = parseInt(slot.uvi || 0);

      const slotSeverity = SituationReportView.getWeatherSeverity(slot, isHighIntensity);

      maxWindOverall = Math.max(maxWindOverall, w); // Update the overall max wind
      maxRainOverall = Math.max(maxRainOverall, r); // Update the overall max rain
      maxUviOverall = Math.max(maxUviOverall, u);
      minTempOverall = Math.min(minTempOverall, t); // Update min temp
      maxTempOverall = Math.max(maxTempOverall, t); // Update max temp
      
      let effectiveSev = slotSeverity.severity;
      // Sanity check: Ensure low rain/wind doesn't trigger a Red (2) severity penalty
      if (effectiveSev === 2 && r < 70 && w < 30 && t < 35 && t >= 0 && f >= -2) effectiveSev = (r >= 40 || w >= 15) ? 1 : 0;
      maxWeatherSeverity = Math.max(maxWeatherSeverity, effectiveSev);
    });
    
    // Penalty for recent rain / Muddy conditions
    if (weatherObj.recentRain) {
      missionScore -= 10;
      scoreExplanation += `• -10: Recent heavy rain / Muddy paths\n`;
    }

    // Penalties based on overall worst conditions
    if (maxWindOverall >= 25) {
      const finalWindPenalty = Math.round((maxWindOverall - CONFIG.SCORE_THRESHOLDS.WIND_PENALTY_START) * (maxWindOverall > 45 ? CONFIG.SCORE_THRESHOLDS.WIND_PENALTY_FACTOR_HIGH : CONFIG.SCORE_THRESHOLDS.WIND_PENALTY_FACTOR_NORMAL));
      missionScore -= finalWindPenalty;
      scoreExplanation += `• -${finalWindPenalty}: High wind impact (${maxWindOverall} km/h overall)\n`;
    }
    if (maxRainOverall >= 40) {
      const rainPenalty = Math.round(maxRainOverall / 4);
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

  return { 
    missionScore, 
    scoreExplanation, 
    scoreColor, 
    maxWeatherSeverity,
    // Map fields for SituationReportView
    value: missionScore,
    explanation: scoreExplanation,
    color: scoreColor,
    pulseClass: missionScore < 40 ? "vis-alert-pulse" : "",
    alertIcon: missionScore < 40 ? "⚠️ " : ""
  };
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
  SessionService.clear();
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
  
  const activeHrs = duration === 'quick' ? 3 : (duration === 'day' ? 8 : CONFIG.HUMAN.ACTIVE_HRS_OVERNIGHT);
  const restHrs = duration === 'overnight' ? CONFIG.HUMAN.REST_HRS_OVERNIGHT : 0;

  const checklist = [];

  // Determine base rates from CONFIG
  let type = "low";
  if (searchAct.includes("run") || searchAct.includes("cycl")) type = "aerobic";
  else if (searchAct.includes("hike")) type = "standard";
  
  let { hWR, dWR, hCR, dCR } = CONFIG.HYDRATION_RATES[type];

  // Environmental multipliers
  const envMult = nutritionTemp >= 28 ? 1.6 : (nutritionTemp > 25 ? 1.3 : 1.0);
  const dogEnvMult = nutritionTemp >= 28 ? 1.8 : (nutritionTemp > 25 ? 1.5 : 1.0);

  if (nutritionTemp >= 28) { 
    hWR *= 1.6; 
    dWR *= 1.8; 
  } else if (nutritionTemp > 25) { 
    hWR *= 1.3; 
    dWR *= 1.5; 
  }

  // Calculate Totals (Active + Resting metabolism)
  const humanWater = ((hWR * userWeight * activeHrs) + (CONFIG.HUMAN.REST_WATER * envMult * userWeight * restHrs)) / 1000;
  const humanCals = Math.round((hCR * userWeight * activeHrs) + (CONFIG.HUMAN.REST_CAL * userWeight * restHrs));
  
  checklist.push({ name: `💧 Water (Human): ${humanWater.toFixed(1)}L`, weight: humanWater, consumable: true });
  checklist.push({ name: `🍎 Food (Human): ${humanCals.toLocaleString()} kcal`, weight: parseFloat((humanCals / 4000).toFixed(2)), consumable: true });

  if (dogComing && dogWeight > 0) {
    const dogWater = ((dWR * dogWeight * activeHrs) + (CONFIG.DOG.REST_WATER * dogEnvMult * dogWeight * restHrs)) / 1000;
    const dogCals = Math.round((dCR * dogWeight * activeHrs) + (CONFIG.DOG.REST_CAL * dogWeight * restHrs));
    
    checklist.push({ name: `🐾 Water (Dog): ${dogWater.toFixed(1)}L`, weight: dogWater, consumable: true });
    checklist.push({ name: `🦴 Food (Dog): ${dogCals.toLocaleString()} kcal`, weight: parseFloat((dogCals / 3500).toFixed(2)), consumable: true });
  }

  return { checklist };
}

/**
 * Refactored Gear Fetching Helpers (SRP)
 */
function _fetchClothingGear(repo, searchAct, searchTmp) {
  const data = repo.getClothingValues();
  if (data.length === 0) return { clothing: {}, dogActive: "-" };

  const headers = data[0].map(h => h.toString().toLowerCase().trim());
  const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));
  
  const idx = {
    act: findIdx(["activity"]), temp: findIdx(["temp", "min expected"]),
    active: findIdx(["active"]), static: findIdx(["static", "carry"]),
    shell: findIdx(["shell"]), bottom: findIdx(["bottom"]),
    shoes: findIdx(["shoes"]), gloves: findIdx(["gloves"]),
    acc: findIdx(["accessories"]), dog: findIdx(["dog"])
  };

  const row = data.slice(1).find(r => 
    (r[idx.act] || "").toString().toLowerCase().includes(searchAct) && 
    (r[idx.temp] || "").toString().replace(/\s+/g, '').toLowerCase() === searchTmp
  );

  if (!row) return { clothing: {}, dogActive: "-" };

  return {
    clothing: {
      active: row[idx.active] || "-", static: row[idx.static] || "-",
      shell: row[idx.shell] || "-", bottom: row[idx.bottom] || "-",
      shoes: row[idx.shoes] || "-", gloves: row[idx.gloves] || "-",
      accessories: row[idx.acc] || "-"
    },
    dogActive: row[idx.dog] || "-"
  };
}

function _fetchSleepGear(repo, mode, searchTmp) {
  const data = repo.getSleepValues();
  let tableStart = 1;
  if (mode === "ultralight") {
    const hIndices = data.reduce((acc, row, i) => row[0].toString().includes("Min Temp") ? [...acc, i] : acc, []);
    if (hIndices.length >= 2) tableStart = hIndices[1] + 1;
  }

  const row = data.slice(tableStart).find(r => (r[0] || "").toString().toLowerCase().trim() === searchTmp);
  if (!row) return { sleep: {}, dogSleep: "-" };

  return {
    sleep: {
      pad: row[1] || "-", tent: row[2] || "-", bag: row[3] || "-", 
      base: (row[4] || "-") + " + " + (row[5] || "-"), acc: row[6] || "-"
    },
    dogSleep: row[7] || "-"
  };
}

function _determineWeatherBasedExtras(weather, targetTemp, baseGearString) {
  let extraC = [], extraD = [];
  let peakRain = 0, peakWind = 0;

  if (weather && weather.missionSlots) {
    weather.missionSlots.forEach(s => {
      if (s) { // Ensure s is not undefined before accessing its properties
        peakRain = Math.max(peakRain, parseInt(s.rain) || 0);
        peakWind = Math.max(peakWind, parseInt(s.wind) || 0);
      }
    });
  }

  if (peakRain > 40) { extraC.push("Waterproof shell"); extraD.push("Rain cape"); }
  if (peakWind >= 15) {
    if (!baseGearString.includes("windbreaker") && !baseGearString.includes("windstopper")) extraC.push("Windbreaker");
    if (peakWind > 25) { extraC.push("Hard-shell layer"); extraD.push("Wind blocker"); }
  }
  
  const peakFeel = weather && weather.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.feel))) : targetTemp;
  if (peakFeel > 30) { extraC.push("Sun hoodie"); extraD.push("Cooling bandana"); }
  
  const highlight = (list) => list.length > 0 ? `<b style="color: #e67e22;">${list.join(" + ")}</b>` : "-";
  return { clothing: highlight(extraC), dog: highlight(extraD) };
}

function _compileFinalGearList(result, nutrition, weather, duration) {
  const uniqueList = [...CONFIG.BASE_GEAR, ...nutrition.checklist];
  
  // UV Protection
  const currentUvi = (weather && weather.current) ? (weather.current.uvi || 0) : 0;
  const peakUvi = (weather && weather.peak) ? (weather.peak.uvi || 0) : 0;
  const activeUvi = (duration === 'quick') ? currentUvi : peakUvi;

  if (activeUvi >= 6) {
    uniqueList.push({ name: "Sunscreen 🧴", weight: 0.05 }, { name: "Lip Balm (SPF) 💄", weight: 0.01 });
  }

  // Merge Clothing & Sleep
  const rawItems = [
    ...Object.values(result.clothing),
    ...Object.values(result.sleep),
    result.dog.active,
    result.dog.sleep
  ];

  rawItems.forEach(val => {
    if (!val || ["-", "None", "No gear found"].includes(val) || val.trim() === "") return;
    
    // Handle "Item + Item" strings
    const items = val.toString().split("+");
    items.forEach(item => {
      const clean = item.replace(/<[^>]*>?/gm, '').trim(); // Remove HTML tags from 'extra' highlights
      if (clean && !uniqueList.some(i => i.name === clean)) {
        uniqueList.push({ name: clean, weight: CONFIG.AVG_ITEM_WEIGHT });
      }
    });
  });

  return uniqueList;
}

/**
 * GLOBAL ADVICE ORCHESTRATOR (SOLID: Open/Closed Principle)
 * You can add new advice modules to 'AdviceModules' without changing this function.
 */
function getHazardAdvice(p) {
  let advice = [];
  const add = (text, type, title) => advice.push({ text, type, title });
  
  // Flatten hierarchy defensively: prioritize flattened params, fall back to check object
  const ctx = { ...(p.check || {}), ...p, add };

  Object.values(AdviceModules).forEach(module => {
    try {
      module.check(ctx);
    } catch (e) {
      console.error(`Advice Module Error: ${e.message}`);
    }
  });

  return advice;
}

/**
 * MODULAR ADVICE LOGIC (SOLID: Single Responsibility)
 */
const AdviceModules = {
  ThermalAdvice: {
    check(ctx) {
      const t = ctx.temp || 0, f = ctx.feel || 0;
      if (t <= 11 && t >= 7) {
        ctx.add(`It's ${t}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING');
      }
      if (t >= 30 && (ctx.humidity || 0) >= 70) {
        ctx.add("High humidity prevents sweat evaporation. Extreme heat stroke risk.", "warning", "🌡️ HEAT STROKE RISK");
      }
      if (f < 7) {
        ctx.add(`RealFeel is ${f}°C. Your body burns ~20% more fuel to stay warm.`, 'warning', '🧊 COLD ALERT');
      }
      if (t < 10) {
        if (f < 4) ctx.add("Fleece-lined neck seal is critical.", "clothing", "🧣 THERMAL BUFF");
        else ctx.add("Blocks the chill without overheating.", "clothing", "🧣 LIGHT BUFF");
      }
    }
  },

  DogAdvice: {
    check(ctx) {
      if (!ctx.dogComing) return;
      const t = ctx.temp || 0;
      if (t > 30) {
        ctx.add("Asphalt is likely >45°C. Do the '7-second hand test'.", "dog", "🐾 PAW SAFETY");
      }
    }
  },

  SafetyAdvice: {
    check(ctx) {
      if (ctx.missionScore < 40 && ((ctx.feel || 0) < 10 || (ctx.rain || 0) > 30)) {
        ctx.add("Critical risk of hypothermia. Prioritize staying dry.", "warning", "🌡️ HYPOTHERMIA RISK");
      }
      if (ctx.duration === 'quick' && ctx.isNight) {
        ctx.add("Mission starting after dark. Navigation is difficult; verify GPS tracks.", "warning", "🔦 NIGHT NAVIGATION");
      }
      if ((ctx.wind || 0) > 40) {
        ctx.add("Winds >40 km/h. High risk for trailers or loaded bikes.", "warning", "⚠️ GALE WARNING");
      }
    }
  },

  EnvironmentalAdvice: {
    check(ctx) {
      const uvi = ctx.uvi || 0;
      if (uvi >= 3 && !ctx.isNight) {
        const risk = uvi >= 11 ? "EXTREME" : (uvi >= 8 ? "VERY HIGH" : (uvi >= 6 ? "HIGH" : "MODERATE"));
        ctx.add(`Actual UV Index is ${uvi} (${risk}). Apply SPF protection.`, "warning", "☀️ UV RADIATION ALERT");
      }
      if ((ctx.rain || 0) > 40) {
        ctx.add(`${ctx.rain}% chance of rain. Flash storms possible.`, "weather", "🌧️ RAIN ALERT");
      }
    }
  }
};
