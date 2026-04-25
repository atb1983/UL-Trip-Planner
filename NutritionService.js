/**
 * NutritionService: Dedicated math for hydration and calories.
 */
const NutritionService = {
  calculate(p) {
    const { searchAct, duration, nutritionTemp, userWeight, dogWeight, dogComing } = p;
    const activeHrs = duration === 'quick' ? 3 : (duration === 'day' ? 8 : CONFIG.HUMAN.ACTIVE_HRS_OVERNIGHT);
    const restHrs = duration === 'overnight' ? CONFIG.HUMAN.REST_HRS_OVERNIGHT : 0;

    let type = searchAct.includes("run") || searchAct.includes("cycl") ? "aerobic" : (searchAct.includes("hike") ? "standard" : "low");
    let { hWR, dWR, hCR, dCR } = CONFIG.HYDRATION_RATES[type];

    const envMult = nutritionTemp >= 28 ? 1.6 : (nutritionTemp > 25 ? 1.3 : 1.0);
    
    const humanWater = ((hWR * userWeight * activeHrs) + (CONFIG.HUMAN.REST_WATER * envMult * userWeight * restHrs)) / 1000;
    const humanCals = Math.round((hCR * userWeight * activeHrs) + (CONFIG.HUMAN.REST_CAL * userWeight * restHrs));
    
    const checklist = [
      { name: `💧 Water (Human): ${humanWater.toFixed(1)}L`, weight: humanWater, consumable: true },
      { name: `🍎 Food (Human): ${humanCals.toLocaleString()} kcal`, weight: parseFloat((humanCals / 4000).toFixed(2)), consumable: true }
    ];

    if (dogComing && dogWeight > 0) {
      checklist.push({ name: `🐾 Water (Dog): ${((dWR * dogWeight * activeHrs) / 1000).toFixed(1)}L`, weight: 0.5, consumable: true });
    }
    return { checklist };
  }
};