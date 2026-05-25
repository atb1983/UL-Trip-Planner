/**
 * NutritionService: Dedicated math for hydration and calories.
 */
const NutritionService = {
  calculate(p) {
    const { searchAct, missionWindow, nutritionTemp, userWeight, dogWeight, dogComing } = p;
    const { type: missionType, durationHours } = missionWindow;

    let activeHrs, restHrs;

    // SINGLE SOURCE OF TRUTH: Dynamically calculate phase hours based on the mission window
    if (missionType === 'quick') {
      activeHrs = Math.max(1, durationHours - 1); // e.g., 4h total -> 3h active
      restHrs = 0;
    } else if (missionType === 'day') {
      // Cap activity at 10 hours, even for 24h blocks, but allow it to be lower for "Rest of Day" starts
      activeHrs = Math.min(durationHours, 10);
      restHrs = Math.max(0, durationHours - activeHrs);
    } else if (missionType === 'overnight') {
      // Scalable Overnight Logic: Distributed based on 24h segments to handle 32h vs 48h windows
      const dayScale = durationHours / 24;
      activeHrs = APP_CONSTANTS.HUMAN.ACTIVE_HRS_OVERNIGHT * dayScale;
      restHrs = APP_CONSTANTS.HUMAN.REST_HRS_OVERNIGHT * dayScale;
    } else {
      activeHrs = 3;
      restHrs = 0;
    }

    let intensityType = searchAct.includes("run") || searchAct.includes("cycl") ? "aerobic" : (searchAct.includes("hike") ? "standard" : "low");
    let { hWR, dWR, hCR, dCR } = APP_CONSTANTS.HYDRATION_RATES[intensityType]; // Uses APP_CONSTANTS

    // Environmental Multiplier (SRP: Impacts both active and rest phases in HEAT)
    let envMult = 1.0;
    if (nutritionTemp >= 35) envMult = 1.8; // Reduced from 2.2
    else if (nutritionTemp >= 28) envMult = 1.5; // Reduced from 1.6
    else if (nutritionTemp > 25) envMult = 1.2; // Reduced from 1.3

    
    // Apply multiplier to active rate as well (Sweat rate increases significantly in heat)
    const humanWater = ((hWR * envMult * userWeight * activeHrs) + (APP_CONSTANTS.HUMAN.REST_WATER * envMult * userWeight * restHrs)) / 1000; // Uses APP_CONSTANTS
    
    // Heat stress increases metabolic rate (heart works harder to cool body)
    const humanCals = Math.round(((hCR * userWeight * activeHrs) + (APP_CONSTANTS.HUMAN.REST_CAL * userWeight * restHrs)) * (envMult > 1.3 ? 1.15 : 1.0));
    
    const hWaterRate = (hWR * envMult * userWeight) / 1000;
    const hCalsRate = Math.round((hCR * userWeight) * (envMult > 1.3 ? 1.15 : 1.0));
    const dWaterRate = dogComing ? (dWR * envMult * dogWeight) / 1000 : 0;
    const dCalsRate = dogComing ? Math.round((dCR * dogWeight) * (envMult > 1.3 ? 1.15 : 1.0)) : 0;

    // Electrolyte Calculation (Standard UL: ~1.5 tabs per 1L, higher in heat)
    const tabsPerLiter = envMult >= 1.6 ? 2 : 1.5;
    const electrolyteTabs = Math.ceil(humanWater * tabsPerLiter);

    const checklist = [
      { name: `💧 Water (Human): ${humanWater.toFixed(1)}L`, weight: humanWater, consumable: true, categoryType: 'nutrition' },
      { name: `🍎 Food (Human): ${humanCals.toLocaleString()} kcal`, weight: parseFloat((humanCals / 4000).toFixed(2)), consumable: true, categoryType: 'nutrition' },
    ];

    if (electrolyteTabs > 0) {
      checklist.push({ name: `⚡ Electrolytes: ${electrolyteTabs} tabs`, weight: electrolyteTabs * 0.005, consumable: true, categoryType: 'nutrition' });
    }

    let totalDogWater = 0;
    let totalDogCals = 0;
    if (dogComing && dogWeight > 0) {
      // Include dog resting hydration and heat scaling // Uses APP_CONSTANTS
      totalDogWater = ((dWR * envMult * dogWeight * activeHrs) + (APP_CONSTANTS.DOG.REST_WATER * envMult * dogWeight * restHrs)) / 1000; // Uses APP_CONSTANTS
      totalDogCals = Math.round(((dCR * dogWeight * activeHrs) + (APP_CONSTANTS.DOG.REST_CAL * dogWeight * restHrs)) * (envMult > 1.3 ? 1.15 : 1.0));
      checklist.push({ name: `🐶 Water (Dog): ${totalDogWater.toFixed(1)}L`, weight: totalDogWater, consumable: true, categoryType: 'nutrition' });
      checklist.push({ name: `🦴 Food (Dog): ${totalDogCals.toLocaleString()} kcal`, weight: parseFloat((totalDogCals / 4000).toFixed(2)), consumable: true, categoryType: 'nutrition' });
    }

    const totalHrs = activeHrs + restHrs;
    const totalMissionWater = humanWater + totalDogWater;
    const totalMissionCals = humanCals + totalDogCals;

    let summaryText = `Total for <b>${totalHrs}h mission</b>: You need <b>${humanWater.toFixed(1)}L</b> water`;
    if (dogComing && totalDogWater > 0) {
      summaryText += ` + <b>${totalDogWater.toFixed(1)}L</b> (dog)`;
    }
    summaryText += ` and <b>${humanCals.toLocaleString()} kcal</b>`;
    if (dogComing && totalDogCals > 0) {
      summaryText += ` + <b>${totalDogCals.toLocaleString()} kcal</b> (dog)`;
    }
    summaryText += ` in total.`;

    return { 
      checklist, 
      activeHrs, restHrs, totalHrs,
      hWaterRate, hCalsRate, dWaterRate, dCalsRate, tabsPerLiter,
      humanWater, humanCals, electrolyteTabs, totalDogWater, totalDogCals,
      summaryText,
      totalWater: humanWater, // Alias for legacy UI compatibility
      totalCals: humanCals    // Alias for legacy UI compatibility
    };
  }
};