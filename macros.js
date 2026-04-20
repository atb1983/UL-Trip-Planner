/**
 * CONFIGURATION: Centralized "Magic Numbers" for easy tuning
 */
const CONFIG = {
  AVG_ITEM_WEIGHT: 0.380, // kg
  THRESHOLDS: [
    { max: 0, label: "<0°C" }, { max: 2, label: "0–2°C" }, { max: 5, label: "2–5°C" },
    { max: 8, label: "5–8°C" }, { max: 12, label: "8–12°C" }, { max: 15, label: "12–15°C" },
    { max: 18, label: "15–18°C" }
  ],
  DOG: {
    COAT_ADJUSTMENT: { 'short': 0, 'double': -4, 'long': -7 }, // How much "colder" can they handle?
    WATER_BASE: 40, // ml per kg per day (base)
  },
  WEATHER: {
    CACHE_VERSION: "weather_v3_",
    CACHE_TTL: 900 // 15 mins
  },
  SHEETS: {
    CLOTHING: "Clothing & Activities",
    SLEEP: "Sleep System"
  }
};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🏔️ Trip Planner')
      .addItem('🔍 Calculate my gear', 'showGearDialog')
      .addToUi();
}

function showGearDialog() {
  var html = HtmlService.createHtmlOutputFromFile('Dialog')
      .setWidth(700)
      .setHeight(850); 
  SpreadsheetApp.getUi().showModalDialog(html, 'Trip Planner');
}

function doGet() {
  // This serves your 'index.html' file (or whatever your HTML file is named)
  return HtmlService.createTemplateFromFile('Dialog') // Change 'index' to your HTML filename
      .evaluate()
      .setTitle('Trip Planner & Gear Calc')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL) // Extra compatibility
      .addMetaTag('viewport', 'width=device-width, initial-scale=1'); // CRITICAL for mobile
}

function getGearData(activity, manualTemp, cityInput, useLiveWeather, sleepMode, duration, dogComing, dogCoat) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    
    // Helper to safely get sheets
    const getSheet = (name) => {
      const sheet = ss.getSheetByName(name);
      if (!sheet) throw new Error(`Sheet "${name}" not found. Please check CONFIG.`);
      return sheet;
    };

    var weather = getWeather(cityInput);

    var gearRange = manualTemp;
    var tempUsedText = "";
    var targetTemp = 0;
    var context = "Manual";

    if (useLiveWeather && weather) {
      // 1. Determine which temperature to care about

      if (duration === 'quick') {
        // Use current temp (T1 is usually the immediate forecast)
        targetTemp = weather.current.feel;
        context = "Right Now";
      } 
      else if (duration === 'day') {
        // Use the Max Temp for today (T1 High)
        targetTemp = parseInt(weather.t1.temp);
        context = "Peak";
      } 
      else {
        // Overnight: Take the minimum "Feels Like" (T3/Dawn)
        targetTemp = parseInt(weather.t3.feel);
        context = "Night Min";
      }

      // 2. Map the temperature to your Spreadsheet categories
      const temp = parseFloat(targetTemp); // Force the temperature to be a number (remove any °C or strings)

      // 2. Map the temperature
      let match = CONFIG.THRESHOLDS.find(t => temp <= t.max);
      gearRange = match ? match.label : "18–22°C";

        // 2. Fix tempUsed to be human-readable for the UI
      // Example result: "8–12°C (Feels 11°C Now)"
      tempUsedText = `${gearRange} (Feels ${targetTemp}°C ${context})`;
    } else {
      tempUsedText = manualTemp;
      const match = manualTemp ? manualTemp.match(/\d+/) : null;
      const firstValue = match ? parseInt(match[0]) : 0;
      targetTemp = firstValue;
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
      weight: "0.00",
      weightType: "actual"
    };

    var adviceObj = getAdvice(weather, duration, targetTemp, useLiveWeather, activity, dogComing, dogCoat);
    result.statusHtml = adviceObj.status;
    result.adviceHtml = adviceObj.advice;

    var totalWeight = 0;

    var searchAct = activity.toLowerCase().trim();
    var searchTmp = gearRange.replace(/\s+/g, '').toLowerCase(); // Remove all spaces

    // 2. FETCH CLOTHING
    var clothData = getSheet(CONFIG.SHEETS.CLOTHING).getDataRange().getValues();

    for (var i = 1; i < clothData.length; i++) {
      // Activity is column 0, Min Temp is column 1
      var cellAct = clothData[i][0] ? clothData[i][0].toString().toLowerCase() : "";
      var cellTmp = clothData[i][1] ? clothData[i][1].toString().replace(/\s+/g, '').toLowerCase() : "";

      if (cellAct.includes(searchAct) && cellTmp === searchTmp) {
        result.clothing = {
          active: clothData[i][2] || "-",
          static: clothData[i][3] || "-",
          shell: clothData[i][4] || "-",
          bottoms: clothData[i][5] || "-",
          gloves: clothData[i][6] || "-",
          acc: clothData[i][7] || "-"
        };
        
        // Accumulate weights if they exist in Column K (Index 10)
        if (!isNaN(parseFloat(clothData[i][10]))) totalWeight += clothData[i][10];

        result.dog.active = clothData[i][8] || "-";
        break;
      }
    }

    // 3. FETCH SLEEP SYSTEM (Sheet: Sleep System)
    if (sleepMode === "none") {
      // If "none", ensure sleep items are cleared
      result.sleep = { pad: "-", bag: "-", base: "-", tent: "-" };
      result.dog.sleep = "-";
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
          result.sleep = {
            pad: sleepData[j][1] || "-",
            tent: sleepData[j][2] || "-",
            bag: sleepData[j][3] || "-",
            base: (sleepData[j][4] || "-") + " + " + (sleepData[j][5] || "-"),
            acc: (sleepData[j][6] || "-")
          };
          
          // Accumulate weight from Sleep System Column I (Index 8)
          if (!isNaN(parseFloat(sleepData[j][8]))) totalWeight += sleepData[j][8];
          result.dog.sleep = sleepData[j][7] || "-";
          break;
        }
      }
    }

    // 3. LIST & WEIGHT CALCULATION
    var items = [
      result.clothing.active, result.clothing.static, result.clothing.shell, 
      result.clothing.bottoms, result.clothing.gloves, result.clothing.acc, 
      result.sleep.pad, result.sleep.bag, result.sleep.base, result.sleep.tent,
      result.dog.active, result.dog.sleep
    ];
    
    // Base gear for every mission
      var uniqueList = [
      "Backpack 🎒", 
      "Stakes 📍",
      "Ground Sheet / Net 🕸️",
      "Headlamp 🔦", 
      "First Aid Kit 🩹", 
      "Water Filter 💧",
      "Powerbank 🔋", 
      "Microfiber Towel 🧼",  // Compact and dries fast
      "Toothbrush & Paste 🪥" // Hygiene essentials
    ];

    if (result.sleep.tent !== "-") uniqueList.push(result.sleep.tent);

    items.forEach(function(val) {
      if (!val || val === "-" || val === "None" || val === "No gear found") return;
      val.toString().split("+").forEach(function(item) {
        var clean = item.trim();
        if (clean && uniqueList.indexOf(clean) === -1) uniqueList.push(clean);
      });
    });

    result.totalList = uniqueList;
    
    // Use actual weight if found, otherwise use a smarter estimate
    if (totalWeight > 0) {
      result.weight = totalWeight.toFixed(2);
      result.weightType = "measured";
    } else {
      result.weight = (uniqueList.length * CONFIG.AVG_ITEM_WEIGHT).toFixed(2);
      result.weightType = "estimated";
    }

    return result;
  } catch(e) { return { error: e.toString() }; }
}

function getWeather(cityInput) {
  var city = cityInput || "Ciudad Real, ES";
  var cache = CacheService.getScriptCache();
  var cached = cache.get(CONFIG.WEATHER.CACHE_VERSION + city);
  
  if (cached) return JSON.parse(cached);

  var apiKey = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
  
  if (!apiKey) {
    console.error("Missing OPENWEATHER_KEY in Script Properties");
    return null;
  }
  
  try {
    var url = `https://api.openweathermap.org/data/2.5/forecast?q=${encodeURIComponent(city)}&appid=${apiKey}&units=metric`;
    var response = UrlFetchApp.fetch(url);
    var json = JSON.parse(response.getContentText());

    var list = json.list;
    var d1_raw = list[0].dt_txt.split(" ")[0]; 
    var d2_raw = list.find(item => !item.dt_txt.includes(d1_raw)).dt_txt.split(" ")[0]; 

    var todayBlocks = list.filter(item => item.dt_txt.includes(d1_raw));
    var maxTempToday = -99;
    var bestBlockToday = todayBlocks[0];

    todayBlocks.forEach(block => {
      if (block.main.temp_max > maxTempToday) {
        maxTempToday = block.main.temp_max;
        bestBlockToday = block;
      }
    });

    function formatSlot(match) {
      if (!match) return { temp: "N/A", feel: "N/A", wind: "0", rain: "0%" };
      const t = match.main.temp;
      const rh = match.main.humidity;
      const v = match.wind.speed * 3.6; // Convert m/s to km/h
      
      return {
        temp: Math.round(t) + "°C",
        feel: Math.round(match.main.feels_like) + "°C",
        wind: Math.round(v) + " km/h",
        rain: Math.round(match.pop * 100) + "%",
        humidity: rh + "%",
        condition: match.weather[0] ? match.weather[0].main : ""
      };
    }

    // Helper to get the time string "HH:mm" from the weather block
    const getTime = (block) => block.dt_txt.split(" ")[1].substring(0, 5);

    // Find the absolute coldest slot in the next 24 hours (usually T3)
    var coldBlock = list.slice(0, 16).reduce((min, b) => b.main.temp < min.main.temp ? b : min, list[0]);

    // Calculate Daylight Duration (Today)
    const daylightSecs = json.city.sunset - json.city.sunrise;
    const dH = Math.floor(daylightSecs / 3600);
    const dM = Math.floor((daylightSecs % 3600) / 60);

    var weatherData = {
      location: json.city.name,
      cityId: json.city.id,
      sunset: new Date(json.city.sunset * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
      sunrise: new Date(json.city.sunrise * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
      daylight: `${dH}h ${dM}m`,
      d1: d1_raw.split("-")[2] + "/" + d1_raw.split("-")[1],
      d2: d2_raw.split("-")[2] + "/" + d2_raw.split("-")[1],

      // NEW MAPPING
      current: formatSlot(list[0]),         // The forecast for right now
      
      peak: formatSlot(bestBlockToday),     // The daytime max we calculated
      peakTime: getTime(bestBlockToday),    // Time of the peak (e.g., 15:00)
      
      cold: formatSlot(coldBlock),          // The coldest slot found
      coldTime: getTime(coldBlock),         // Time of the cold (e.g., 06:00)

      // Legacy support (keeps old code from breaking)
      t1: formatSlot(bestBlockToday),
      t3: formatSlot(coldBlock)
    };

    // Cache for 15 minutes (900 seconds)
    cache.put(CONFIG.WEATHER.CACHE_VERSION + city, JSON.stringify(weatherData), CONFIG.WEATHER.CACHE_TTL);
    
    return weatherData;

  } catch(e) { return null; }
}

function getAdvice(weatherObj, duration, manualTemp, useLiveWeather, activity, dogComing, dogCoat) {
  var adv = [];
  var statusEmoji = "🟢"; 
  var statusMsg = " CONDITIONS LOOK GOOD";
  var act = activity.toLowerCase();

  let check = {};
  if (useLiveWeather && weatherObj) {
    if (duration === 'quick') {
      check.temp = parseInt(weatherObj.current.temp);
      check.feel = parseInt(weatherObj.current.feel);
      check.wind = parseInt(weatherObj.current.wind);
      check.rain = parseInt(weatherObj.current.rain);
      check.humidity = parseInt(weatherObj.current.humidity);
      check.label = "Current";
    } else if (duration === 'overnight') {
      check.temp = parseInt(weatherObj.cold.temp);
      check.feel = parseInt(weatherObj.cold.feel);
      check.wind = parseInt(weatherObj.peak.wind);
      check.rain = parseInt(weatherObj.peak.rain);
      check.humidity = parseInt(weatherObj.cold.humidity);
      check.label = "Minimum";
    } else {
      check.temp = parseInt(weatherObj.peak.temp);
      check.feel = parseInt(weatherObj.peak.feel);
      check.wind = parseInt(weatherObj.peak.wind);
      check.rain = parseInt(weatherObj.peak.rain);
      check.humidity = parseInt(weatherObj.peak.humidity);
      check.label = "Peak";
    }
    check.source = "Live Weather mode";
  } else {
    let mTemp = parseInt(manualTemp);
    check.temp = mTemp;
    check.feel = mTemp;
    check.wind = 0; 
    check.rain = 0;
    check.source = "Manual mode";
    check.label = "Input";
  }

  const isStaticDog = (act.includes("cycling") && dogComing);

  // --- 1. STATUS & HAZARD LOGIC (Updated for Spain Extremes) ---
  if (check.wind > 40 || check.rain > 70 || check.temp > 38 || (check.feel < -2)) {
    statusEmoji = "🔴";
    statusMsg = " EXTREME: STAY ALERT";
  } else if (check.temp > 32 || check.temp < 10 || check.wind > 25) {
    statusEmoji = "🟡";
    statusMsg = " NOTICEABLE CONDITIONS";
  }

  // Helper to wrap advice in a UI-friendly card with an optional header
  const wrapAdv = (text, type = 'info', title = '') => {
    const titleHtml = title ? `<div class="advice-card-title">${title}</div>` : '';
    return `<div class="advice-card advice-${type}">${titleHtml}${text}</div>`;
  };

  // Dog Thermal Adjustment
  const coatDiff = CONFIG.DOG.COAT_ADJUSTMENT[dogCoat] || 0;
  const dogColdLimit = 11 + coatDiff;

  // --- 2. THE "CHILLY" ZONE (10°C Threshold) ---
  if (check.temp <= 11 && check.temp >= 7) {
    adv.push(wrapAdv(`It's ${check.temp}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING'));
    if (isStaticDog && check.temp <= dogColdLimit) {
      adv.push(wrapAdv(`${dogColdLimit}°C is the thermal limit for your dog's coat type. Ensure she has a wind-blocker/blanket.`, "dog", "🐾 DOG CARE"));
    }
  }

  // --- 3. EXTREME HEAT LOGIC (Hot city Style) ---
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

  // --- 4. COLD & RAIN ---
  if (check.feel < 7) {
      adv.push(wrapAdv(`RealFeel is ${check.feel}°C. Your body burns ~20% more fuel to stay warm.`, 'warning', '🧊 COLD ALERT'));

      if (dogComing) {
          let dogColdNote = "";
          if (isStaticDog) {
              dogColdNote = `At ${check.feel}°C, a static ${dogCoat}-coat breed is at high risk. Use a **thermal coat + insulated base**.`;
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
    if (isCold) adv.push(wrapAdv(`${windSpeed} km/h winds. High-collar shell recommended.`, "weather", "🌬️ WIND CHILL"));
    if (dogComing) {
      if (isStaticDog) adv.push(wrapAdv("Close trailer mesh to stop the 'wind-tunnel' effect.", "dog", "🐾 DOG WIND-BLOCK"));
      else if (isCold) adv.push(wrapAdv("Small dogs need a wind-proof layer today.", "dog", "🐾 DOG COAT"));
    }
    if (act.includes("cycling") && windSpeed > 20) adv.push(wrapAdv("Heavy headwind detected. Adjust energy intake +15%.", "nutrition", "🚲 DRAG ALERT"));
  }

  // --- 6. ACCESSORIES & PROTECTIONS ---
  const weatherMain = (check.weather && check.weather[0]) ? check.weather[0].main.toLowerCase() : "";
  const weatherDesc = (check.weather && check.weather[0]) ? check.weather[0].description.toLowerCase() : "";
  const isSunny = weatherMain.includes("clear") || weatherDesc.includes("sun") || weatherMain.includes("clouds") === false;
  
  if (isSunny) {
      adv.push(wrapAdv("High solar intensity. Protect your eyes from UV glare.", "info", "🕶️ SUNGLASSES"));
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

  // --- 7. NEW: ENVIRONMENTAL & LOGISTICS (Points 1 & 2) ---
  
  // Condensation Logic (Dew Point Approximation)
  // If humidity is high and temp is low, dew point is very close to ambient temp
  if (check.humidity > 85 && check.temp < 15) {
    adv.push(wrapAdv("High humidity detected. Expect internal tent condensation (Dew Point proximity). Keep gear away from tent walls.", "weather", "💧 CONDENSATION RISK"));
  }

  // Battery Logistics
  if (check.temp < 5) {
    adv.push(wrapAdv("Cold temperatures significantly reduce Li-ion capacity. Sleep with your powerbank and phone inside your sleeping bag.", "nutrition", "🔋 BATTERY DRAIN"));
  }

  if (check.temp > 32) {
    adv.push(wrapAdv("High heat increases battery internal resistance. Avoid charging devices in direct sunlight or enclosed bike bags.", "warning", "🔋 THERMAL STRESS"));
  }

  // Nutrition
  if (act.includes("cycling")) {
    const nutritionTxt = check.temp > 30 ? "Prioritize liquid carbs over solids." : "Aim for 30-60g carbs/hr.";
    adv.push(wrapAdv(nutritionTxt, "nutrition", "🚲 FUELING STRATEGY"));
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

  // --- HEADER UI ---
  const descLabel = check.label === "Minimum" ? "Overnight Low" : 
                    check.label === "Peak" ? "Daytime Peak" : 
                    check.label === "Current" ? "Feels Like Now" : "Setting";

  var header = `
    <div class="status-banner" data-status="${statusEmoji}">
      <div class="status-msg">${statusEmoji} ${statusMsg}</div>
      <div class="status-subtext">Source: ${check.source} | ${check.temp}°C (${descLabel})</div>
    </div>`;

  // Wrap the Tip in a card as well
  adv.push(wrapAdv(getRandomULTip().replace('🚀 **UL TIP**: ', ''), 'tip', '🚀 ROCKET TIP'));

  return {
    status: header,
    advice: `<div class="advice-container">${adv.join("")}</div>`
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