/**
 * AdviceEngine: Modular hazard and UL tips.
 */
function getHazardAdvice(p) {
  let advice = [];
  const add = (text, type, title) => advice.push({ text, type, title });
  const ctx = { ...(p.check || {}), ...p, add };

  Object.values(AdviceModules).forEach(module => {
    try { module.check(ctx); } catch (e) { console.error(`Advice Error: ${e.message}`); }
  });

  // Filter duplicates (some modules might trigger same tips)
  advice = advice.filter((v, i, a) => a.findIndex(t => (t.text === v.text && t.title === v.title)) === i);


  // Add the random UL tip directly to the advice array
  advice.push(getRandomULTip());
  return advice;
}

const AdviceModules = {
  ThermalAdvice: {
    check(ctx) {
      const t = ctx.temp || 0, f = ctx.feel || 0;
      if (t <= 10 && t >= 6) ctx.add(`It's ${t}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING'); // Uses APP_CONSTANTS
      const hThreshold = ctx.isHighIntensity ? 25 : 30;
      if (t >= hThreshold && (ctx.humidity || 0) >= 70) ctx.add("High intensity effort + humidity prevents sweat evaporation. Heat stroke risk.", "warning", "🌡️ HEAT STROKE");
      if (f < 10) ctx.add(`RealFeel is ${f}°C. Body burns ~20% more fuel to stay warm.`, 'warning', '🧊 COLD ALERT');
    }
  },
  WindAdvice: {
    check(ctx) {
      const w = ctx.maxWind || 0;
      if (w >= 40) ctx.add(`Gale force winds (${w}km/h) detected. Expect significant resistance and stability issues.`, 'warning', '🚩 WIND HAZARD');
      else if (w >= 25) ctx.add(`Moderate winds (${w}km/h). Consider wind-blocking layers and secure gear.`, 'weather', '🚩 WIND ALERT');
      else if (w >= 15) ctx.add(`Breezy conditions (${w}km/h). A windbreaker is recommended for exposed sections.`, 'weather', '🚩 BREEZY');
    }
  },
  DogAdvice: {
    check(ctx) {
      if (!ctx.dogComing) return;
      const t = ctx.temp || 0;
      if (t > 30) ctx.add("Asphalt is likely >45°C. Do the '7-second hand test'.", "dog", "🐾 PAW SAFETY");
      if (t >= 32) {
        ctx.add("Dogs are highly susceptible to heatstroke as they rely on panting to cool down. Limit output and prioritize water and deep shade.", "dog", "🐾 CANINE HEAT RISK");
      }
    }
  },
  SafetyAdvice: {
    check(ctx) {
      if (ctx.missionScore < 40) {
        const isHot = ctx.targetTemp >= 30;
        const title = isHot ? "🥵 HEAT EXHAUSTION" : "🌡️ HYPOTHERMIA RISK";
        const text = isHot ? "Critical safety margin. Prioritize shade and constant hydration." : "Critical safety margin. Prioritize staying dry.";
        ctx.add(text, "warning", title);
      }
      if (ctx.durationHours <= 6 && ctx.isNight) ctx.add("Trip starting after dark. Verify GPS tracks.", "warning", "🔦 NIGHT NAVIGATION");
    }
  },
  TerrainAdvice: {
    check(ctx) {
      if (ctx.weatherObj && ctx.weatherObj.recentRain) {
        const isCycling = (ctx.activity || "").toLowerCase().includes("cycl");
        const hazard = isCycling ? "Slippery tarmac & Muddy trails" : "Muddy trails";
        ctx.add(`${hazard} detected from recent rain. Expect slower pace and adjust footwork/tactics accordingly.`, 'warning', '🛡️ GEAR & TACTICS');
      }
    }
  },
  SleepAdvice: {
    check(ctx) {
      if (ctx.durationHours >= 18 && ctx.sleepMode === SLEEP_MODE_ULTRALIGHT) {
        ctx.add("Ultralight sleep systems trade comfort and margin for weight. Monitor nighttime lows closely.", "warning", "🛌 SLEEP RISK");
      }
    }
  },
  FootwearAdvice: {
    check(ctx) {
      if (ctx.targetTemp < 10) {
        ctx.add("Thicker thermal socks can increase foot volume and friction. Monitor hotspots and consider using liners or anti-chafe balm to prevent blisters.", "clothing", "🧦 FOOT CARE");
      }
    }
  },
  UVAdvice: {
    check(ctx) {
      const uvi = ctx.uvi || 0;
      if (uvi >= 8) ctx.add("High UV levels detected. Protective clothing (hoodies/hats) and SPF 50+ are critical to prevent exhaustion.", "weather", "☀️ UV PROTECTION");
      else if (uvi >= 5) ctx.add("Moderate UV exposure. Eye protection and sunscreen recommended.", "weather", "🕶️ SUN SAFETY");
    }
  },
  TacticalAdvice: {
    check(ctx) {
      const isAero = (ctx.activity || "").toLowerCase().match(/run|cycl/);
      if (isAero && ctx.maxRain >= 20) {
        ctx.add("Aerobic effort in rain increases chafe risk. Apply anti-chafe balm to high-friction areas before starting.", "warning", "🏃 CHAFE ALERT");
      }
      if ((ctx.activity || "").toLowerCase().includes("cycl") && ctx.maxWind >= 30) {
        ctx.add("High winds create instability on bikes. Maintain a firm grip and reduce speed on exposed descents.", "warning", "🚴 CYCLING STABILITY");
      }
    }
  },
  CampingAdvice: {
    check(ctx) {
      if (ctx.durationHours < 18) return;
      if (ctx.maxRain >= 40) {
        ctx.add("Heavy rain predicted. Avoid camping in depressions or near river banks to prevent flooding/drainage issues.", "warning", "⛺ SITE SELECTION");
      }
      if (ctx.targetTemp < 5) {
        ctx.add("Cold night: Keep electronics and water filters inside your quilt/sleeping bag to prevent battery drain or freezing damage.", "tip", "🔋 COLD PROTECTION");
      }
      if (ctx.recentRain && ctx.durationHours >= 18) { 
        ctx.add("Recent rain increases ground saturation. Expect soft ground, reduced stake holding power, and potential for pooling.", "warning", "💦 GROUND SATURATION");
      }
    }
  },
  TickAdvice: {
    check(ctx) {
      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth();
      // Ticks are active March (2) to October (9) when temps are above 4°C
      if (month >= 2 && month <= 9 && (ctx.temp || 0) > 4) {
        ctx.add("Tick season is active in your area. Perform regular body checks and treat clothing with Permethrin if passing through brush or tall grass.", "warning", "🕷️ TICK ALERT");
      }
    }
  },
  AgricultureAdvice: {
    check(ctx) {
      const country = ctx.weatherObj?.rawOpenWeatherMapData?.current?.sys?.country || "";
      const isSpain = country === "ES" || (ctx.cityInput || "").toLowerCase().includes("spain");
      if (!isSpain) return;

      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth(); // 0-11
      // Summer Harvest: June (5), July (6), August (7)
      if (month >= 5 && month <= 7) {
        ctx.add("Peak harvest season in rural Spain. Expect heavy machinery on tracks and intense field activity during cooler early mornings and late evenings.", "rural", "🚜 HARVEST PEAK");
      }
      // Autumn sowing
      if (month >= 8 && month <= 10) {
        ctx.add("Autumn sowing season: Expect intermittent tractor movement and soil preparation on rural tracks.", "rural", "🚜 AGRO ACTIVITY");
      }

      ctx.add("Respect private property: Always close gates behind you to prevent livestock from escaping. Do not disturb farm animals.", "rural", "🐄 FARM ETIQUETTE");
      if (month >= 3 && month <= 10) { // Broader season for farm dog activity
        ctx.add("Be aware of farm dogs, especially near isolated cortijos or livestock. Approach cautiously and avoid sudden movements.", "rural", "🐕 FARM DOGS");
      }

      // Chemical/Irrigation alerts
      if (month >= 2 && month <= 8) {
        ctx.add("Chemical spraying window (March-August): If you see tractor lights in fields at night, move upwind to avoid drift. Avoid drinking from 'Acequias' (irrigation channels) due to potential runoff.", "rural", "🧪 AGRO-CHEMICAL ALERT");
      }
      if (month >= 3 && month <= 9) {
        ctx.add("Irrigation hazard: Tracks near channels can be extremely slippery. Avoid walking on concrete edges of water channels.", "rural", "💧 SLIPPERY TRACKS");
      }
    }
  },
  HuntingAdvice: {
    check(ctx) {
      const country = ctx.weatherObj?.rawOpenWeatherMapData?.current?.sys?.country || "";
      const isSpain = country === "ES" || (ctx.cityInput || "").toLowerCase().includes("spain");
      if (!isSpain) return;

      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth(); // 0-11
      const day = date.getDay(); // 0-6 (0 is Sunday)
      const pool = [];

      // General Season: October (9) to February (1)
      const isSeason = (month >= 9 || month <= 1);
      if (!isSeason) return;

      // High activity on weekends per Spanish data: Sat(6), Sun(0)
      const isWeekend = [6, 0].includes(day);

      if (isSeason && isWeekend) {
        ctx.add("Peak hunting weekend. Stay on established paths and respect 'Coto Privado de Caza' signs (diagonal white/black rectangles). Activity is highest at sunrise and sunset. Wear bright colors.", "rural", "🏹 HUNTING PEAK");
      }

      if (isSeason && ctx.isNight) {
        pool.push({ text: "Night hunting (Wild Boar control) may be active. If moving after dark, use a headlamp to ensure you are identified by hunters in fixed positions.", type: "rural", title: "🐗 NIGHT HUNTING" });
      }

      pool.push({ text: "If you hear multiple shots or see groups with dogs (Montería), stay on main firebreaks. If you must cross a valley, make noise or wear bright colors to be identified.", type: "rural", title: "🏹 BALLISTIC SAFETY" });
      pool.push({ text: "Avoid hunting blinds and high seats. They are often camouflaged and can be dangerous if you are not seen.", type: "rural", title: "⚠️ HUNTING BLINDS" });
      pool.push({ text: "Check local hunting calendars ('calendario de caza') for specific dates and zones, especially if planning off-trail routes.", type: "rural", title: "🗓️ HUNTING CALENDAR" });
      pool.push({ text: "Always wear bright, visible clothing (e.g., blaze orange or bright yellow) when in rural areas during hunting season, even if not on a weekend.", type: "rural", title: "🟠 VISIBLE CLOTHING" });

      // Pick 2 random safety tips from the pool
      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  StealthCampingAdvice: {
    check(ctx) {
      if (ctx.durationHours < 18) return;

      const country = ctx.weatherObj?.rawOpenWeatherMapData?.current?.sys?.country || "";
      const isSpain = country === "ES" || (ctx.cityInput || "").toLowerCase().includes("spain");

      if (isSpain) {
        ctx.add("Wild camping is strictly forbidden in Spanish National Parks (Picos de Europa, Sierra Nevada, Ordesa, Doñana). Respect regional laws to avoid heavy fines.", "warning", "🚫 PROHIBITED AREA");
      }
      ctx.add("Stealth camping: Arrive at dusk, depart at dawn ('Llegar tarde, salir pronto'). Ensure no silhouette is visible against the skyline from nearby tracks. Leave no trace.", "tip", "🥷 STEALTH TACTICS");
      ctx.add("Pack out all waste, including food scraps and toilet paper. Bury human waste at least 6 inches deep and 200 feet from water sources.", "tip", "♻️ LEAVE NO TRACE");
      ctx.add("Avoid camping directly next to water sources (rivers, lakes, springs) to prevent contamination and allow wildlife access.", "tip", "💧 WATER SOURCE ETIQUETTE");

      const pool = [
        { text: "Stealth camping: Arrive at dusk, depart at dawn ('Llegar tarde, salir pronto'). Ensure no silhouette is visible against the skyline from nearby tracks. Leave no trace.", type: "tip", title: "🥷 STEALTH TACTICS" },
        { text: "Pack out all waste, including food scraps and toilet paper. Bury human waste at least 6 inches deep and 200 feet from water sources.", type: "tip", title: "♻️ LEAVE NO TRACE" },
        { text: "Avoid camping directly next to water sources (rivers, lakes, springs) to prevent contamination and allow wildlife access.", type: "tip", title: "💧 WATER SOURCE ETIQUETTE" }
      ];

      if (ctx.isNight) {
        ctx.add("Light discipline: Use red-light mode on your headlamp to preserve night vision and avoid being spotted from a distance.", "tip", "🔦 LIGHT DISCIPLINE");
        ctx.add("Avoid setting up near rural tracks; these are often used by farmers or rangers in the very early morning hours.", "tip", "⛺ SITE DISCRETION");
        ctx.add("Strictly no fires. Use a small gas stove for cooking or cold soak to avoid smoke and light signatures.", "warning", "🚫 NO FIRES");
        pool.push({ text: "Light discipline: Use red-light mode on your headlamp to preserve night vision and avoid being spotted from a distance.", type: "tip", title: "🔦 LIGHT DISCIPLINE" });
        pool.push({ text: "Avoid setting up near rural tracks; these are often used by farmers or rangers in the very early morning hours.", type: "tip", title: "⛺ SITE DISCRETION" });
      }

      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  WildlifeAdvice: {
    check(ctx) {
      const country = ctx.weatherObj?.rawOpenWeatherMapData?.current?.sys?.country || "";
      const isSpain = country === "ES" || (ctx.cityInput || "").toLowerCase().includes("spain");
      if (!isSpain) return;

      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth();

      // Mosquitoes: April (3) to October (9)
      if (month >= 3 && month <= 9) {
        ctx.add("Mosquito activity is high, especially near irrigation channels and wetlands. Use mesh and repellent at dusk/dawn.", "rural", "🦟 MOSQUITO ALERT");
      }

      // Wild Boar
      if (month >= 8 || month <= 2) { // Peak activity late summer to winter
        ctx.add("Wild boar are active, especially at night. Avoid disturbing them and secure food properly. If encountered, make noise and slowly back away.", "rural", "🐗 WILD BOAR ALERT");
      }

      // Snakes: Spring to Autumn
      if (month >= 2 && month <= 9) {
        ctx.add("Snakes are active. Be cautious around stone walls, rock piles, and sunny scrubland. Watch your step and avoid putting hands where you can't see.", "rural", "🐍 REPTILE ALERT");
      }

      // General wildlife
      if (month >= 3 && month <= 6) { // Nesting/breeding season
        ctx.add("Wildlife breeding season: Be extra cautious not to disturb nesting birds or young animals. Keep a respectful distance.", "rural", "🐣 WILDLIFE BREEDING");
      }

      // Guard Dogs
      ctx.add("Livestock areas: If you encounter Mastins (guard dogs), stay calm, do not run, and slowly create distance. They are protecting their flock.", "rural", "🐕 GUARD DOGS");
      ctx.add("Do not feed wild animals. It habituates them to humans and can lead to aggressive behavior and dependency.", "rural", "🚫 DO NOT FEED");
    }
  },
  FloodAdvice: {
    check(ctx) {
      const country = ctx.weatherObj?.rawOpenWeatherMapData?.current?.sys?.country || "";
      const isSpain = country === "ES" || (ctx.cityInput || "").toLowerCase().includes("spain");
      if (!isSpain) return;

      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth();
      
      // Flash flood risk (Autumn/Spring storms)
      const isFloodMonth = [2, 3, 4, 8, 9, 10].includes(month);
      const hasRain = (ctx.maxRain || 0) > 20 || (ctx.weatherObj && ctx.weatherObj.recentRain);

      if (isFloodMonth && hasRain) {
        ctx.add("Flash flood risk: Avoid camping in 'Ramblas' (dry riverbeds), 'Barrancos' (ravines), or seasonal streams. Storms upstream can cause sudden water surges.", "warning", "🌊 RAMBLA HAZARD");
        ctx.add("Monitor local flood alerts and weather warnings, especially during heavy rainfall. Have an escape route planned if camping near water.", "warning", "🚨 FLOOD ALERT");
      }
      if (!isFloodMonth || !hasRain) return;
      
      const pool = [
        { text: "Flash flood risk: Avoid camping in 'Ramblas' (dry riverbeds), 'Barrancos' (ravines), or seasonal streams. Storms upstream can cause sudden water surges.", type: "warning", title: "🌊 RAMBLA HAZARD" },
        { text: "Monitor local flood alerts and weather warnings, especially during heavy rainfall. Have an escape route planned if camping near water.", type: "warning", title: "🚨 FLOOD ALERT" }
      ];
      pool.sort(() => 0.5 - Math.random()).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  NavigationAdvice: {
    check(ctx) {
      const pool = [];
      if (ctx.durationHours > 6) {
        ctx.add("Always carry a physical map and compass, and know how to use them. Batteries die, screens break.", "tip", "🗺️ ANALOG NAVIGATION");
        ctx.add("Ensure your GPS device or phone is fully charged and has offline maps downloaded for your route.", "tip", "📱 DIGITAL NAVIGATION");
        pool.push({ text: "Always carry a physical map and compass, and know how to use them. Batteries die, screens break.", type: "tip", title: "🗺️ ANALOG NAVIGATION" });
        pool.push({ text: "Ensure your GPS device or phone is fully charged and has offline maps downloaded for your route.", type: "tip", title: "📱 DIGITAL NAVIGATION" });
      }
      if (ctx.isNight) {
        ctx.add("Night navigation is challenging. Confirm your route and waypoints before dark. Use a headlamp with a red-light mode.", "warning", "🔦 NIGHT NAVIGATION");
      }
      if (ctx.isNight) pool.push({ text: "Night navigation is challenging. Confirm your route and waypoints before dark. Use a headlamp with a red-light mode.", type: "warning", title: "🔦 NIGHT NAVIGATION" });

      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  TacticalGearAdvice: {
    check(ctx) {
      if (ctx.durationHours < 18) return; // Only for overnight trips
      const pool = [
        { text: "Cold soaking saves weight by eliminating stove/fuel, but manage flavor fatigue on long trips.", type: "tip", title: "❄️ COLD SOAKING" },
        { text: "Manage condensation: Maintain airflow through your shelter even in cold weather.", type: "tip", title: "💧 CONDENSATION" },
        { text: "Adjust your pack straps every hour to shift the weight between shoulders and hips.", type: "tip", title: "🎒 PACK ADJUSTMENT" },
        { text: "Keep a dedicated 'dry set' of clothes for camp only to ensure thermal recovery.", type: "warning", title: "🛡️ THERMAL RECOVERY" },
        { text: "Loosen your shoes during breaks to allow feet to swell and reduce blister risk.", type: "tip", title: "👟 FOOT RELIEF" },
        { text: "Sil-nylon shelters sag when wet. Re-tension your guy lines before bed during rain.", type: "tip", title: "⛺ FABRIC TENSION" }
      ];
      // Select 2 random tactical insights
      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  FieldRepairAdvice: {
    check(ctx) {
      if (ctx.durationHours < 18) return; // Only for multi-day/overnight missions
      const pool = [
        { text: "Carry a small strip of Tenacious Tape for instant field repairs on shells, quilts, or sleeping pads.", type: "tip", title: "🩹 INSTANT PATCH" },
        { text: "A needle and a few feet of high-strength thread can save a mission if a strap or seam fails.", type: "warning", title: "🧵 SEWING KIT" },
        { text: "Include a spare buckle or cord lock in your repair kit to mitigate critical hardware failure.", type: "tip", title: "⚙️ SPARE PARTS" },
        { text: "If your water filter flow slows down, try back-flushing it in the field to restore output.", type: "warning", title: "💧 FILTER CARE" },
        { text: "Clean your stove burner with a small wire or needle if the flame becomes inconsistent.", type: "tip", title: "🔥 STOVE CARE" },
        { text: "Carry a small tube of Seam Grip for permanent repairs once you have a dry window.", type: "tip", title: "🛡️ PERMANENT FIX" }
      ];
      // Select 2 random maintenance insights
      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  NutritionAdvice: {
    check(ctx) {
      if (ctx.targetTemp >= 30) {
        ctx.add("Heat increases electrolyte loss. Sip consistently rather than gulping, and ensure salt intake matches water volume.", "nutrition", "💧 HYDRATION TACTICS");
      }
      if (ctx.targetTemp < 5 && ctx.durationHours >= 18) {
        ctx.add("Your body burns extra fuel to maintain core temp while sleeping. Eat a high-fat snack right before bed.", "nutrition", "🍎 COLD METABOLISM");
      }
    }
  }
};

function getRandomULTip() {
  const tips = [
    "Smartwater bottles are the UL standard for weight and durability.",
    "Ditch heavy dry bags for Ziploc freezer bags or Nylofume liners.",
    "Cutting your toothbrush handle saves weight and pack space.",
    "Digitalize your maps and guidebooks to save significant weight.",
    "Cold soaking food saves the weight of a stove and fuel.",
    "Use a buff as a pillow case, a towel, or extra neck warmth.",
    "Wear your 'static' insulation while setting up camp to trap heat early.",
    "Trail runners dry much faster than waterproof boots after water crossings.",
    "The 'Big Three' (Pack, Shelter, Sleep) are your best weight-saving targets.",
    "Shake your quilt before bed to maximize loft and warmth.",
    "Keep your rain shell in an outside pocket for instant deployment.",
    "Tape hotspots immediately—don't wait for a blister to form."
  ];
  return { text: tips[Math.floor(Math.random() * tips.length)], type: 'tip', title: '🚀 ROCKET TIP' };
}