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

function getGearData(activity, manualTemp, cityInput, useLiveWeather, sleepMode, duration, dogComing) {
  try {
    var weather = getWeather(cityInput);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    var gearRange = manualTemp;
    var targetTemp = "";

    if (useLiveWeather && weather) {
      // 1. Determine which temperature to care about
      var context = "";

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
      if (temp < 0) {
        gearRange = "<0°C";
      } else if (temp <= 2) {
        gearRange = "0–2°C";
      } else if (temp <= 5) {
        gearRange = "2–5°C";
      } else if (temp <= 8) {
        gearRange = "5–8°C";
      } else if (temp <= 12) {
        gearRange = "8–12°C";
      } else if (temp <= 15) {
        gearRange = "12–15°C";
      } else if (temp <= 18) {
        gearRange = "15–18°C";
      } else {
        gearRange = "18–22°C";
}
        // 2. Fix tempUsed to be human-readable for the UI
      // Example result: "8–12°C (Feels 11°C Now)"
      tempUsedText = `${gearRange} (Feels ${targetTemp}°C ${context})`;

    } else {
      tempUsedText = manualTemp;
      const firstValue = parseInt(manualTemp.match(/\d+/)) || 0;
      targetTemp = firstValue;
    }

    var result = {
      activity: activity,
      tempUsed: targetTemp,
      tempUsedText: tempUsedText,
      context: context,
      weather: weather,
      advice: getAdvice(weather, duration, targetTemp, useLiveWeather, activity, dogComing),
      clothing: { active: "-", static: "-", shell: "-", bottoms: "-", gloves: "-", acc: "-" },
      dog: { active: "-", sleep: "-" },
      sleep: { pad: "-", bag: "-", base: "-", tent: "-" }, 
      totalList: [],
      weight: "0.00"
    };

    var searchAct = activity.toLowerCase().trim();
    var searchTmp = gearRange.replace(/\s+/g, '').toLowerCase(); // Remove all spaces

    // 2. FETCH CLOTHING
    var clothSheet = ss.getSheetByName("Clothing & Activities");
    var clothData = clothSheet.getDataRange().getValues();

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
      var sleepSheet = ss.getSheetByName("Sleep System");
      var sleepData = sleepSheet.getDataRange().getValues();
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
    result.weight = (uniqueList.length * 0.415).toFixed(2);

    return result;
  } catch(e) { return { error: e.toString() }; }
}

function getWeather(cityInput) {
  var city = cityInput || "Ciudad Real, ES";
  var apiKey = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
  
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
      var t = match.main.temp;
      var v = match.wind.speed * 3.6;
      var feel = t;
      if (t <= 10 && v > 4.8) {
        feel = 13.12 + (0.6215 * t) - (11.37 * Math.pow(v, 0.16)) + (0.3965 * t * Math.pow(v, 0.16));
      }
      return {
        temp: Math.round(t) + "°C",
        feel: Math.round(feel) + "°C",
        wind: Math.round(v) + " km/h",
        rain: Math.round(match.pop * 100) + "%"
      };
    }

    // Helper to get the time string "HH:mm" from the weather block
    const getTime = (block) => block.dt_txt.split(" ")[1].substring(0, 5);

    // Find the absolute coldest slot in the next 24 hours (usually T3)
    var coldBlock = list.slice(0, 16).reduce((min, b) => b.main.temp < min.main.temp ? b : min, list[0]);

    return {
      location: json.city.name,
      cityId: json.city.id,
      sunset: new Date(json.city.sunset * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
      sunrise: new Date(json.city.sunrise * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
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

  } catch(e) { return null; }
}

function getAdvice(weatherObj, duration, manualTemp, useLiveWeather, activity, dogComing) {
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
      check.label = "Current";
    } else if (duration === 'overnight') {
      check.temp = parseInt(weatherObj.cold.temp);
      check.feel = parseInt(weatherObj.cold.feel);
      check.wind = parseInt(weatherObj.peak.wind);
      check.rain = parseInt(weatherObj.peak.rain);
      check.label = "Minimum";
    } else {
      check.temp = parseInt(weatherObj.peak.temp);
      check.feel = parseInt(weatherObj.peak.feel);
      check.wind = parseInt(weatherObj.peak.wind);
      check.rain = parseInt(weatherObj.peak.rain);
      check.label = "Peak";
    }
    check.source = "Live Weather";
  } else {
    let mTemp = parseInt(manualTemp);
    check.temp = mTemp;
    check.feel = mTemp;
    check.wind = 0; 
    check.rain = 0;
    check.source = "Manual Input";
    check.label = "Input";
  }

  const isStaticDog = (act.includes("cycling") && dogComing);

  // --- 1. STATUS & HAZARD LOGIC (Updated for Spain Extremes) ---
  if (check.wind > 40 || check.rain > 70 || check.temp > 38 || (check.feel < -2)) {
    statusEmoji = "🔴";
    statusMsg = " EXTREME CONDITIONS";
  } else if (check.temp > 32 || check.temp < 10 || check.wind > 25) {
    statusEmoji = "🟡";
    statusMsg = " NOTICEABLE CONDITIONS";
  }

  // --- 2. THE "CHILLY" ZONE (10°C Threshold) ---
  if (check.temp <= 11 && check.temp >= 7) {
    adv.push(`🧣 **CHILLY MORNING**: It's ${check.temp}°C. You'll be warm while active, but your core will cool fast during stops.`);
    if (isStaticDog) {
      adv.push("🐾 **DOG CARE**: 10°C is the 'Blanket Threshold' for small dogs in baskets. Ensure she has a wind-blocker.");
    }
  }
  
  // --- 3. EXTREME HEAT LOGIC (Hot city Style) ---
  if (check.temp > 30) {
    adv.push(`☀️ **HEAT PROFILE**: ${check.label} of ${check.temp}°C.`);
    
    if (check.temp > 35) {
      adv.push("🔥 **EXTREME HEAT**: Avoid riding between 14:00 and 18:00. Thermal stress is high.");
      adv.push("🧂 **ELECTROLYTES**: Water isn't enough; you need salts to prevent cramping in this dry heat.");
    }

    if (dogComing) {        
      adv.push("🐾 **PAW SAFETY**: Pavement can be 20°C hotter than air. If you can't hold your hand on the asphalt for 5 seconds, it's too hot for her to walk.");
      if (check.temp > 33) adv.push("🌡️ **DOG COOLING**: Wet her fur slightly to help with evaporative cooling since dogs don't sweat.");
      if (check.temp > 23) adv.push(`⚠️ **PAW ALERT**: Asphalt could be >45°C. Do the "7-second hand test" before letting 🐾 walk on road.`);
    }
  }
  
  // --- 4. COLD & RAIN ---
  if (check.feel < 7) {
      // Human Advice
      adv.push(`🧊 **COLD ALERT**: RealFeel is ${check.feel}°C. Your body burns ~20% more fuel just to stay warm.`);

      if (dogComing) {
          let dogColdNote = "";
          
          if (isStaticDog) {
              // Logic for a dog in a bike trailer or sitting still
              dogColdNote = `🐾 **CRITICAL DOG CARE**: At ${check.feel}°C, a static small breed dog is at high risk. Must use a **thermal coat + insulated base** in the trailer. Check paws for shivering.`;
          } else {
              // Logic for an active dog (walking/running)
              dogColdNote = `🐾 **ACTIVE DOG CARE**: Your dog would be  moving, but small breeds lose heat fast. Use a light windbreaker and keep her dry to prevent "Wet-Chill" hypothermia.`;
          }
          
          adv.push(dogColdNote);
      }
  }

    // --- 5. WIND & AERODYNAMICS ---
    const windSpeed = check.wind; // Assuming km/h
    const isCold = check.feel < 12;
    const isVeryCold = check.feel < 5;

    if (windSpeed > 10) {
      // Case A: Human Wind-Chill
      if (isCold) {
        adv.push(`🌬️ **WIND CHILL**: ${windSpeed} km/h winds making it feel colder. A high-collar windbreaker is essential to protect your neck.`);
      }

      // Case B: The Dog (Specific to 8.7kg size)
      if (dogComing) {
        if (isStaticDog) {
          // Dog in trailer/stationary
          adv.push(`🐾 **DOG WIND-BLOCK**: In the trailer, the "wind-tunnel" effect is real. Close the front mesh or use a cover to prevent her core temp from dropping.`);
        } else if (isCold) {
          // Dog walking
          adv.push(`🐾 **DOG COAT**: Wind strips heat from her fur quickly. If your dog is under 10kg, her surface-to-volume ratio means she needs a wind-proof layer today.`);
        }
      }

      // Case C: Cycling Drag (Mechanical)
      if (act.includes("cycling") && windSpeed > 20) {
        adv.push(`🚲 **DRAG ALERT**: Strong gusts (${windSpeed} km/h). If towing the trailer, expect significantly higher energy drain. Adjust hydration +10%.`);
      }
    }

    // --- 6. ACCESSORIES & PROTECTIONS ---
    const weatherMain = (check.weather && check.weather[0]) ? check.weather[0].main.toLowerCase() : "";
    const weatherDesc = (check.weather && check.weather[0]) ? check.weather[0].description.toLowerCase() : "";

    const isSunny = weatherMain.includes("clear") || 
                    weatherDesc.includes("sun") || 
                    weatherMain.includes("clouds") === false; // If it's not cloudy, assume sun
    
    // Sunglasses Logic
    if (isSunny) {
        adv.push("🕶️ **SUNGLASSES**: High solar intensity today. Protect your eyes from UV and glare.");
    }

    // Head & Neck Protection (The "Beanie & Buff" Logic)
    if (check.feel < 10) {
        if (check.feel < 4) {
            adv.push("🧣 **THERMAL BUFF**: Use a fleece-lined buff. Keep that neck sealed to prevent heat loss.");
            adv.push("🧶 **BEANIE**: Critical for 10%–15% body heat retention in these temps.");
        } else {
            // Just standard cold (4°C to 10°C)
            adv.push("🧣 **LIGHT BUFF**: A thin neck gaiter will block the chill without overheating you.");
            adv.push("🧢 **RUNNING CAP**: Or a light headband to keep the ears warm.");
        }
    }

    // Case D: Extreme Safety
    if (windSpeed > 40) {
      adv.push(`⚠️ **GALE WARNING**: Winds over 40 km/h. High risk of debris and lateral gusts. Consider postponing the mission if using a bike trailer.`);
    }


  // Add a rain specific check if your weather data supports it
  if (check.label.toLowerCase().includes("rain")) {
      adv.push(`🌧️ **HUMIDITY WARNING**: Wet fur loses 90% of its insulating power. Dry the dog immediately upon mission completion.`);
  }

  if (check.wind > 30) {
    adv.push(`🚩 **HIGH WINDS**: ${check.wind} km/h. Crosswinds in open plains (La Mancha) can be dangerous for loaded bikes.`);
  }
  
  if (check.rain > 40) {
    adv.push(`🌧️ **RAIN ALERT**: ${check.rain}% chance. Flash storms can drop temperatures rapidly.`);
  }

  // Nutrition
  if (act.includes("cycling")) {
    adv.push(check.temp > 30 ? "🚲 **HEAT FUEL**: Liquid carbs (gels/drinks) are better than solids when it's this hot." : "🚲 **CADENCE FUEL**: 30-60g carbs/hr.");
  }

  // --- MOSQUITO NET LOGIC (Spring/Summer) ---
  // April (4) to September (8) are the peak bug months Spain
  const now = new Date();
  const month = now.getMonth(); // 0 = Jan, 4 = May
  const isBugSeason = (month >= 3 && month <= 8);
  if (isBugSeason) {
    adv.push("🦟 **MOSQUITO NET**: It's bug season. Pack your head net, especially for stops near water or sunset.");
  }

  // --- BACKPACK LOGIC (Night/Min Temp) ---
  // If the RealFeel is > 15°C, you don't need heavy layers, so a light bag works.
  // Otherwise, you need the hiking pack for extra insulation/layers.
  const minFeel = check.feel; // Assuming this represents your low-point/night feel
  
  if (minFeel > 15) {
    adv.push("🎒 **PACK**: Use your **Light Backpack (25-30L)**. Temperatures are mild enough that extra bulk isn't needed.");
  } else {
    adv.push("🎒 **PACK**: Use your **Large Backpack (40L)**. You'll need the extra space for a beanie, buff, and heavier insulation layers.");
  }

  // DOG
  // --- 1. THE "BASKET CHILL" FACTOR (Wind vs Static) ---
  if (isStaticDog && check.wind > 15 && check.temp < 15) {
      adv.push(`🌬️ **WIND CHILL ALERT**: At ${check.wind} km/h, the air feels much colder to a static dog. Her "Still-Air" insulation is stripped away. **Use the wind-cover for the basket.**`);
  }

  // --- 2. EYE PROTECTION (Dust & Wind) ---
  if (act.includes("cycling") && check.wind > 20) {
      adv.push("🕶️ **EYE SAFETY**: High speeds and dry winds in La Mancha can cause eye irritation or 'Dry Eye' for dogs in baskets. Ensure she can tuck her head or has a small shield.");
  }

  // --- 3. THE "10°C TRANSITION" ---
  if (check.temp <= 12 && check.temp > 5) {
      adv.push("🐕 **VITAL STAT**: Small dogs lose core heat through their paws and belly first. Even if she isn't shivering, a base-layer fleece is recommended for missions over 1 hour.");
  }

  // --- 4. THE SPANISH "OVEN" EFFECT (Heat Stroke) ---
  if (check.temp > 30) {
      adv.push("💧 **DOG HYDRATION**: Dogs only cool via panting and paw pads. Offer water every 30 mins, even if she doesn't 'ask'.");
      
      if (check.temp > 35) {
          adv.push("⚠️ **HEAT STROKE WATCH**: If she starts heavy, 'spatulated' panting (tongue wide and flat), stop immediately in the shade and wet her neck and underarms.");
      }
  }

  // --- 5. THE "BASKET SURFACE" TEMP ---
  if (check.temp > 28) {
      adv.push("🧺 **BASKET TEMP**: Dark-colored baskets or pads can absorb UV and become hot. Place a light-colored towel over her bedding to reflect the Ciudad Real sun.");
  }

  // --- 5. HEADER ---
  var header = `
    <div style='padding: 10px; border-radius: 8px; background: rgba(255,255,255,0.05); text-align: center; margin-bottom: 15px;'>
      <span style='font-size: 1.1em;'>${statusEmoji} <b>${statusMsg}</b></span><br>
      <small style='color: #888;'>Based on ${check.source} ${check.label} (${check.temp}°C)</small>
    </div>`;

  adv.push(getRandomULTip());

  return header + adv.join("<br><br>");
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