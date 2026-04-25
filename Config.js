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
  SCORE_THRESHOLDS: {
    // Intensity
    INTENSITY_PENALTY: 10,

    // Wind Penalties
    WIND_PENALTY_START: 25, // km/h
    WIND_PENALTY_FACTOR_NORMAL: 1,
    WIND_PENALTY_FACTOR_HIGH: 1.5, // for winds > 45 km/h

    // Rain Penalties
    RAIN_PENALTY_THRESHOLD: 30, // %
    RAIN_PENALTY_FACTOR: 3.5, // divisor for rain %

    // Temperature Shift Penalties (Overnight)
    TEMP_SHIFT_THRESHOLD: 8, // °C
    TEMP_SHIFT_PENALTY: 10,
    WIND_SHIFT_THRESHOLD: 20, // km/h
    WIND_SHIFT_PENALTY: 15,

    // Severity Penalties
    SEVERITY_RED_PENALTY: 35,
    SEVERITY_YELLOW_PENALTY: 15,

    // Granular Thermal Penalties (Overall Min/Max)
    THERMAL_CRITICAL_HIGH: 40, THERMAL_CRITICAL_LOW: -5, THERMAL_CRITICAL_PENALTY: 30,
    THERMAL_SEVERE_HIGH: 35, THERMAL_SEVERE_LOW: 0, THERMAL_SEVERE_PENALTY: 20,
    THERMAL_MARGINAL_HIGH: 30, THERMAL_MARGINAL_LOW: 5, THERMAL_MARGINAL_PENALTY: 5,
    THERMAL_MARGINAL_HIGH_INTENSITY_TEMP: 25, // For high intensity activities

    // UV Penalties
    UVI_HIGH: 8, UVI_EXTREME: 11, UVI_PENALTY_HIGH: 10, UVI_PENALTY_EXTREME: 20,

    // Radiant Heat Penalties
    RADIANT_HEAT_TEMP: 28, // °C
    RADIANT_HEAT_PENALTY: 10,

    // Darkness & Visibility Penalties
    DARK_START_PENALTY: 15,
    OVERNIGHT_DARK_PENALTY: 5,
    LOW_VISIBILITY_PENALTY: 10,
    NO_HEADLAMP_PENALTY: 25,
  },
  HYDRATION_RATES: {
    aerobic:  { hWR: 10, dWR: 15, hCR: 9, dCR: 12 },  // Run/Cycle (Dogs pant heavily)
    standard: { hWR: 7,  dWR: 10, hCR: 5.5, dCR: 7 }, // Hike
    low:      { hWR: 1.8, dWR: 3.5, hCR: 3.5, dCR: 3 } // Lean Profile (1.8ml/kg/hr for walking)
  },
  DOG: {
    WATER_BASE: 40, // ml per kg per day (base)
    REST_WATER: 0.6, // Significant reduction for resting dog
    REST_CAL: 1.2,   // kcal/kg/hr during rest
    ACTIVE_HRS_OVERNIGHT: 10, // 10h movement, 14h rest/camp
    REST_HRS_OVERNIGHT: 14
  },
  WEATHER: {
    CACHE_VERSION: "weather_v4",
    CACHE_TTL: 900 // 15 mins
  },
  SHEETS: {
    CLOTHING: "Clothing & Activities",
    SLEEP: "Sleep System"
  },
  HUMAN: {
    REST_WATER: 0.3, // Baseline resting hydration
    REST_CAL: 1.1,   // kcal/kg/hr
    ACTIVE_HRS_OVERNIGHT: 10,
    REST_HRS_OVERNIGHT: 14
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