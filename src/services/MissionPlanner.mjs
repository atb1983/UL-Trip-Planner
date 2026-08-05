/**
 * MissionPlanner: Core Domain Logic and Score Calculation
 */
import { getThresholds, getGearEstimates } from '../utils/config-accessor.mjs';

export var MissionPlanner = class MissionPlanner {
  constructor(repo, userSettings = {}, weatherService) {
    this.repo = repo;
    this.userSettings = userSettings;
    this._weatherService = weatherService || null;
  }

  async plan(params, forceRefresh) {
    globalThis._Logger?.info(`> [PLANNER] Starting mission plan for ${params.cityInput} (Lat: ${params.lat}, Lon: ${params.lon})...`);

    const { activity, manualTemp, cityInput, lat, lon, weatherMode, sleepMode, duration, dogComing, userWeight, dogWeight, startDate, mockScenario, clientOverrides, clientSettings, clientPackedState, clientBriefingOrder, userCount, petCount } = params;

    // SINGLE SOURCE OF TRUTH: Initialize the centralized temporal logic for the mission window
    globalThis._Logger?.info(`> [PLANNER] Handover to WindowService: startDate=${startDate}, duration=${duration}, customStart=${params.customStartTs}`);
    const missionWindow = MissionWindowService.create(startDate, duration, params.customStartTs, params.customDurationHours);

    const startIdx = missionWindow.startIdx; // Retrieve the numerical index resolved by the service
    if (params.customStartTs || params.customDurationHours) {
      globalThis._Logger?.info(`> [PLANNER] Mission window initialized with custom values. Start: ${new Date(missionWindow.start * 1000).toLocaleString()}, Duration: ${missionWindow.durationHours}h`);
    }

    const durationHours = missionWindow.durationHours;

    const userOverrides = clientOverrides; // Use client-provided overrides

    // Pass numeric duration to the weather service
    // P6.2 — prefer injected WeatherService > window seam > legacy singleton.
    const weatherService = this._weatherService
      || (typeof window !== 'undefined' && window.__tdWeatherService)
      || WeatherInteractor;
    let weather = weatherService.getWeatherData({ name: cityInput, lat, lon }, forceRefresh, weatherMode, durationHours, startIdx, manualTemp, mockScenario, missionWindow);
    // Phase 13 — When the live forecast is unavailable (no OpenWeather
    // key on a non-dev user, or a downstream API key that was just
    // rotated out), WeatherInteractor returns null. We don't throw
    // (that would surface as the red 🚨 SERVER ERROR / Communication
    // Failure banner). Instead we transparently fall back to manual-mode
    // synthesis so briefing generation still produces a valid result
    // (gear/nutrition/advice work fine, the weather card renders in its
    // grayed-out degraded state via PluginKeyAvailability on the
    // client). We tag the synthesized object so the client can detect
    // the fallback if it cares (and we'll surface it as `r.weather.
    // synthesized` in the post-processor below too).
    if (!weather) {
      globalThis._Logger?.info("> [PLANNER] Live weather unavailable (" + weatherMode + " mode + no key). Falling back to manual bucket: " + manualTemp);
      weather = weatherService.getWeatherData({ name: cityInput, lat, lon }, forceRefresh, 'manual', durationHours, startIdx, manualTemp, mockScenario, missionWindow);
      if (weather) {
        weather.synthesized = true;
        weather.synthesisReason = weatherMode === 'live' ? 'no-openweather-key' : (weatherMode + '-unavailable');
      }
    }

    // Calculate if forecast data is stale (e.g., older than 6 hours)
    const weatherTimestamp = weather?.dt * 1000; // Convert to milliseconds
    const isForecastStale = weatherTimestamp ? (Date.now() - weatherTimestamp > (6 * 60 * 60 * 1000)) : false;
    const ulTarget = clientSettings.ulTarget || getThresholds().UL_TARGET_WEIGHT; // Use client-provided settings

    const packedItems = Object.keys(clientPackedState); // Use client-provided packed state

    const astroService = ServiceRegistry.getAstroEventsService();
    const astroData = astroService.fetchEvents({ name: cityInput || weather.location, lat, lon }, new Date(weather.dt * 1000), 180, weatherMode) || { events: [] };
    weather.astroEvents = astroData.events;

    const { targetTemp, gearRange } = WeatherProcessingService.resolveThermalContext(weather, weatherMode, manualTemp);

    const actLower = activity.toLowerCase();

    const result = {
      ...params, durationHours, tempUsed: targetTemp, gearRange, weather,
      clothing: { active: "-", static: "-", shell: "-", bottom: "-", shoes: "-", gloves: "-", accessories: "-", socks: "-" },
      dog: { active: "-", sleep: "-", extra: "-" },
      sleep: { pad: "-", tent: "-", bag: "-", base: "-", acc: "-" },
      ulTarget,
      recentRain: weather?.recentRain ?? false, autoDetectedRain: weather?.autoDetectedRain ?? false,
      timestamp: Date.now()
    };

    const searchTmp = gearRange.replace(/\s+/g, '').toLowerCase();
    const overrideKey = `${activity}_${gearRange}_${sleepMode}`.toLowerCase().replace(/\s+/g, '');

    const clothRes = await this.repo.fetchClothingGear(actLower, searchTmp, sleepMode, overrideKey, userOverrides);
    Object.assign(result.clothing, clothRes.clothing); // Use assign to preserve default keys
    result.dog.active = clothRes.dogActive;
    const hasClothingOverride = !!clothRes.isOverride;

    let hasSleepOverride = false;
    // Sleep logic is now threshold-based instead of string-based
    if (durationHours >= 18) {
      const sleepRes = await this.repo.fetchSleepGear(sleepMode, searchTmp, overrideKey, userOverrides);
      Object.assign(result.sleep, sleepRes.sleep);
      result.dog.sleep = sleepRes.dogSleep;
      hasSleepOverride = !!sleepRes.isOverride;
    }
    const logicOverridden = hasClothingOverride || hasSleepOverride;

    const extrasResult = WeatherProcessingService.determineWeatherBasedExtras(weather, result, APP_CONSTANTS.BASE_GEAR);
    result.clothing.extra = extrasResult.clothing;
    result.dog.extra = extrasResult.dog;
    const recommendedItemNames = new Set(extrasResult.recommendedItemNames.map(name => CommonUtils.normalizeGearName(name))); // Normalize for matching

    const gearStr = JSON.stringify(result).toLowerCase();
    const hasHeadlamp = gearStr.includes("headlamp") || APP_CONSTANTS.BASE_GEAR.some(g => g.name.toLowerCase().includes("headlamp")); // Uses APP_CONSTANTS

    // SINGLE SOURCE OF TRUTH: Pre-calculate mission-wide weather extremes for nutrition and advice engine
    const filteredSlots = weather?.missionSlots || [];
    const maxRain = filteredSlots.reduce((max, s) => Math.max(max, parseInt(s.rain || 0)), 0);
    const maxTemp = filteredSlots.reduce((max, s) => Math.max(max, parseInt(s.temp || 0)), 0);
    const maxWind = filteredSlots.reduce((max, s) => Math.max(max, parseInt(s.wind || 0)), 0);
    const maxUvi = filteredSlots.reduce((max, s) => Math.max(max, parseFloat(s.uvi || 0)), 0);
    const minFeel = filteredSlots.length > 0 ? Math.min(...filteredSlots.map(s => parseInt(s.feel))) : targetTemp;

    const nutrition = NutritionService.calculate({ searchAct: actLower, missionWindow: missionWindow, nutritionTemp: maxTemp, userWeight, dogWeight, dogComing, userCount, petCount });

    const uniqueList = this._compileFinalGearList(result, nutrition, weather, durationHours, getGearEstimates(), userOverrides, recommendedItemNames);

    // Consolidate all parameters into a single context object for cleaner function signature
    const missionContext = {
      weatherObj: weather,
      missionWindow: missionWindow,
      durationHours: durationHours, // No change here
      targetTemp: targetTemp,
      temp: targetTemp, // Alias for ThermalAdvice module
      maxTemp: maxTemp,
      feel: minFeel,    // Alias for ThermalAdvice module
      maxWind,
      maxRain,
      maxUvi,
      minFeel,
      weatherMode: weatherMode,
      activity: activity,
      dogComing: dogComing,
      userWeight: userWeight,
      userCount: userCount,
      petCount: petCount,
      dogWeight: dogWeight,
      sleepMode: sleepMode,
      gearRange: gearRange,
      hasHeadlamp: hasHeadlamp,
      startDate: startDate,
      cityInput: cityInput || weather.location,
      totalList: uniqueList, // Renamed from uniqueList to totalList to match SituationReportPresenter's parameter name
      packedItems: packedItems,
      nutrition: nutrition,
      result: result,
      deployedAt: params.deployedAt || null,
      answers: params.answers || {}, // Pass current UI answers for completion status
      logicOverridden: logicOverridden,
      isNewTrip: params.isNewTrip || false,
      briefingOrder: clientBriefingOrder,
      customStartTs: params.customStartTs,
      customDurationHours: params.customDurationHours,
      isForecastStale: isForecastStale // Add this new property
    };

    // Centralized Warning Analysis & Scoring
    globalThis._Logger?.info("> [PLANNER] Analyzing trip hazards and calculating safety score...");
    const intel = WarningService.getTripInsights(missionContext);
    missionContext.advice = intel.alerts;
    missionContext.forecastAlerts = intel.forecastAlerts;
    missionContext.generalAlerts = intel.generalAlerts;
    missionContext.forecastSummary = intel.forecastSummary;
    missionContext.generalSummary = intel.generalSummary;
    missionContext.maxForecastAlertSeverity = intel.maxForecastSeverity;
    missionContext.maxGeneralAlertSeverity = intel.maxGeneralSeverity;
    missionContext.score = intel.score;
    missionContext.severityColor = intel.maxSeverity === 2 ? 'severe' : (intel.maxSeverity === 1 ? 'moderate' : 'stable');

    globalThis._Logger?.info("> [JOURNAL-LOG] Calling Presenter.prepare for journal generation...");
    const reportData = await SituationReportPresenter.prepare(missionContext);

    // Merge Data: Combine Planner logic with Presenter's UI output.
    const finalResult = { // No change here
      ...result,
      ...reportData,
      totalList: uniqueList,
      weight: uniqueList.filter(i => !i.isWorn).reduce((acc, item) => acc + item.weight, 0).toFixed(2),
      nutritionMeta: nutrition,
      gearCategories: APP_CONSTANTS.GEAR_CATEGORIES,
      theme: THEME,
      thresholds: getThresholds()
    };

    globalThis._Logger?.info(`> [PLANNER] Plan complete. Compiling payload for transmission...`);
    // Final aggressive pruning to ensure we stay under Google's serialization limit.
    PayloadOptimizationService.optimize(finalResult, startIdx);

    const payloadSize = JSON.stringify(finalResult).length;
    globalThis._Logger?.info(`> [PLANNER] Final Payload Size: ${(payloadSize / 1024).toFixed(2)} KB`);
    return finalResult;
  }

  static calculateScore(params) {
    return WeatherProcessingService.calculateScore(params);
  }

  _getEstimatedWeight(itemName, estimates, overrides = {}) {
    const lowerName = itemName.toLowerCase();
    const nameWords = lowerName.split(/[\s,._/-]+/);

    // 1. Check User Overrides First (Prioritize measured weight)
    for (const key in overrides) {
      const lowerKey = key.toLowerCase();
      if (lowerName === lowerKey || nameWords.includes(lowerKey)) {
        const entry = overrides[key];
        // Handle legacy numeric overrides or new object overrides
        if (typeof entry === 'object') {
          return {
            weight: parseFloat(entry.weight),
            icon: "⚖️",
            isConsumable: entry.isConsumable || false,
            category: "Override",
            isWorn: entry.isWorn || false
          };
        }
        return { weight: parseFloat(entry), icon: "⚖️", isConsumable: false, isWorn: false };
      }
    }

    // 2. Check Default Estimates (now nested by category)
    for (const category in estimates) {
      for (const keyword in estimates[category]) {
        if (lowerName === keyword || nameWords.includes(keyword)) {
          return { ...estimates[category][keyword], category: category.replace(/^\d+\s*\.\s*/, '') }; // Add category name, remove numbering
        }
      }
    }
    return { weight: APP_CONSTANTS.AVG_ITEM_WEIGHT, icon: "", category: "General" };
  }

  _determineWeatherBasedExtras(res, weather) {
    return WeatherProcessingService.determineWeatherBasedExtras(weather, res, APP_CONSTANTS.BASE_GEAR);
  }

  _compileFinalGearList(result, nutrition, weather, durationHours, GEAR_WEIGHT_ESTIMATES, userOverrides, recommendedItemNames) {
    let filteredBase = [...APP_CONSTANTS.BASE_GEAR]; // Uses APP_CONSTANTS

    if (durationHours < 18) {
      // Remove items that are strictly for overnight/multi-day hygiene and shelter
      filteredBase = filteredBase.filter(item => !APP_CONSTANTS.OVERNIGHT_ONLY_GEAR.some(p => item.name.includes(p)));

      // Add a lighter Daypack for non-overnight missions
      filteredBase.push({ name: "Daypack 🎒", weight: 0.35 });
    }

    if (durationHours <= 6) {
      // Powerbanks are unnecessary for short 3-hour windows
      filteredBase = filteredBase.filter(item => !item.name.includes("Powerbank"));

      // Remove Headlamp if the mission occurs entirely during daylight
      const startIdx = parseInt(result.startDate) || 0;
      const missionStart = weather?.dt || (Date.now() / 1000);
      const sunset = weather?.sunsetRaw || 0;
      const sunrise = weather?.sunriseRaw || 0;
      const isEntirelyDaylight = startIdx === 0 && missionStart >= sunrise && (missionStart + (3 * 3600)) <= sunset;

      if (isEntirelyDaylight) {
        filteredBase = filteredBase.filter(item => !item.name.includes("Headlamp"));
      }
    }

    // Dynamic First Aid Kit + Sunscreen — driven by WGEAR_CFG (resolved by
    // WeatherProcessingService.js, which we assume has already loaded so
    // window.WEATHER_GEAR_CONFIG is set). If WGEAR_CFG is missing (server-side
    // build oddity), a tiny slice FALLBACK below preserves the original
    // hard-coded behaviour so this method stays byte-for-byte equivalent when
    // the build injection is unavailable. Reference source of truth:
    // fixtures/weather-gear-config.json5.
    const _WGEAR_FALLBACK_SLICE = {
      thresholds: {
        uv: { sunscreenMinUvi: 6 },
        insects: {
          bugs:  { tempMinC: 10, months: [3, 4, 5, 6, 7, 8] },
          ticks: { tempMinC:  4, months: [2, 3, 4, 5, 6, 7, 8, 9] },
        },
      },
    };
    const wgear = (typeof window !== 'undefined' && window.WEATHER_GEAR_CONFIG)
      ? window.WEATHER_GEAR_CONFIG
      : _WGEAR_FALLBACK_SLICE;
    const wgUv      = (wgear && wgear.thresholds && wgear.thresholds.uv)        || _WGEAR_FALLBACK_SLICE.thresholds.uv;
    const wgInsects = (wgear && wgear.thresholds && wgear.thresholds.insects)   || _WGEAR_FALLBACK_SLICE.thresholds.insects;

    // Dynamic First Aid Kit: Add Repellent or Tick Tweezers based on environment
    const maxTemp = weather?.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.temp))) : (result.tempUsed || 0);
    const month = new Date().getMonth();
    const isBugs  = wgInsects.bugs.months.includes(month)  && maxTemp > wgInsects.bugs.tempMinC;
    const isTicks = wgInsects.ticks.months.includes(month) && maxTemp > wgInsects.ticks.tempMinC;

    if (isBugs || isTicks) {
      filteredBase = filteredBase.map(item => {
        if (item.name.includes("First Aid Kit")) {
          let additions = [];
          if (isBugs) additions.push("Repellent");
          if (isTicks) additions.push("Tick Tweezers");
          return { ...item, name: `${item.name} (+ ${additions.join(" & ")})` };
        }
        return item;
      });
    }

    const uniqueList = [...filteredBase, ...nutrition.checklist]; // Uses APP_CONSTANTS
    const currentUvi = weather?.current?.uvi || 0;
    if (currentUvi >= wgUv.sunscreenMinUvi) uniqueList.push({ name: "🧴 Sunscreen", weight: 0.05, categoryType: 'safety' });

    const rawItems = [...Object.values(result.clothing || {}), ...Object.values(result.sleep || {}), ...Object.values(result.dog || {})];
    rawItems.forEach(val => {
      if (!val || ["-", "None"].includes(val)) return;
      val.toString().split("+").forEach(item => {
        const clean = item.replace(APP_CONSTANTS.REGEX.HTML, '').trim();
        const normItem = CommonUtils.normalizeGearName(clean);
        if (clean && !uniqueList.some(i => {
          const normExisting = CommonUtils.normalizeGearName(i.name);
          return normExisting === normItem;
        })) {
          const est = this._getEstimatedWeight(clean, GEAR_WEIGHT_ESTIMATES, userOverrides);
          const nameWithIcon = (est.icon && !clean.includes(est.icon)) ? `${clean} ${est.icon}` : clean;

          let itemIsConsumable = est.isConsumable;
          let itemIsWorn = est.isWorn;
          let catType = 'other';
          const cleanLower = clean.toLowerCase();

          // Apply specific rules based on item context
          // Dog gear section: Only Active is worn. Static (sleep) and Extra are packable.
          const isDogWorn = result.dog?.active && result.dog.active.includes(clean);
          const isDogPacked = ['sleep', 'extra'].some(k => result.dog?.[k] && result.dog[k].includes(clean));
          if (isDogWorn || isDogPacked) {
            itemIsWorn = !!isDogWorn;
            catType = 'dog';
          }

          // Human clothing items should be worn (except Static, Shell and Extra)
          const humanWornKeys = ['active', 'bottom', 'shoes', 'gloves', 'accessories', 'socks'];
          const isHumanWorn = humanWornKeys.some(k => result.clothing[k] && result.clothing[k].includes(clean));
          const isHumanPacked = ['static', 'shell', 'extra'].some(k => result.clothing[k] && result.clothing[k].includes(clean));
          if (isHumanWorn) itemIsWorn = true;
          if (isHumanPacked) itemIsWorn = false;
          if (isHumanWorn || isHumanPacked) catType = 'clothing';

          // Sleep system items should be packed (not worn)
          // Check if the item name (clean) appears in any of the sleep gear values (pad, tent, bag, base, acc)
          if (Object.values(result.sleep || {}).some(sleepVal => typeof sleepVal === 'string' && sleepVal.includes(clean))) {
            itemIsWorn = false;
            catType = 'sleep';
          }

          // Nutrition & Hydration items are consumable
          if (est.category && est.category.toLowerCase().includes('nutrition')) {
              itemIsConsumable = true;
              catType = 'nutrition';
          }

          // Fallback mapping for core essentials categories (no change here)
          if (catType === 'other' && est.category) {
            const lowCat = est.category.toLowerCase();
            if (lowCat.includes('safety')) catType = 'safety';
            else if (lowCat.includes('base')) catType = 'base';
          }

          uniqueList.push({
            name: nameWithIcon, weight: est.weight,
            isConsumable: itemIsConsumable, isWorn: itemIsWorn,
            categoryType: catType,
            isRecommended: recommendedItemNames.has(normItem) // Set the flag here
          });
        }
      });
    });
    return uniqueList;
  }
};

/**
 * Core Evaluation Logic
 */
export function calculateMissionScore(params) {
  return WeatherProcessingService.calculateScore(params);
}
