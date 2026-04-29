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

    // Unified Hazard Thresholds (Synced with Severity Logic)
    WIND_ADVISORY: 15, 
    WIND_CRITICAL: 30,
    WIND_PENALTY_FACTOR_NORMAL: 1,
    WIND_PENALTY_FACTOR_HIGH: 1.5,

    RAIN_ADVISORY: 20,
    RAIN_CRITICAL: 40,
    RAIN_PENALTY_FACTOR: 3.5, // divisor for rain %

    // Temperature Shift Penalties (Overnight)
    TEMP_SHIFT_THRESHOLD: 8, // °C
    TEMP_SHIFT_PENALTY: 10,
    WIND_SHIFT_THRESHOLD: 20, // km/h
    WIND_SHIFT_PENALTY: 15,

    // Severity Penalties
    SEVERITY_RED_PENALTY: 35,
    SEVERITY_YELLOW_PENALTY: 15,

    // Thermal Thresholds
    THERMAL_CRITICAL_HIGH: 35, 
    THERMAL_CRITICAL_LOW: 0, 
    THERMAL_FEEL_LOW: -2,
    THERMAL_ADVISORY_LOW: 10,
    THERMAL_ADVISORY_HIGH_NORMAL: 30,
    THERMAL_ADVISORY_HIGH_INTENSITY: 25,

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

    // Pack Weight Limits
    PACK_WEIGHT_LIMIT: 7.5, // kg - Threshold for the weight warning color
    UL_TARGET_WEIGHT: 5.0  // kg - The target "Ultralight" goal
  },
  HYDRATION_RATES: {
    aerobic:  { hWR: 14, dWR: 20, hCR: 12, dCR: 16 }, // Run/Cycle (High output)
    standard: { hWR: 9,  dWR: 14, hCR: 7.5, dCR: 9.5 }, // Hike
    low:      { hWR: 4.5, dWR: 7.5, hCR: 5.5, dCR: 5.5 } // Walk (Revised for safer minimums)
  },
  DOG: {
    WATER_BASE: 40, // ml per kg per day (base)
    REST_WATER: 1.2, // Improved baseline for canine recovery
    REST_CAL: 1.6,   // Revised resting metabolic rate
    ACTIVE_HRS_OVERNIGHT: 10, // 10h movement, 14h rest/camp
    REST_HRS_OVERNIGHT: 14
  },
  WEATHER: {
    CACHE_VERSION: "weather_v9", // Added recentRain to SituationReportView.renderEnvTactics
    CACHE_TTL: 900 // 15 mins
  },
  SHEETS: {
    CLOTHING: "Clothing & Activities",
    SLEEP: "Sleep System"
  },
  HUMAN: {
    REST_WATER: 1.4, // Targeted ~1.5L daily baseline at rest for 70kg
    REST_CAL: 1.4,   // Revised resting metabolic rate
    ACTIVE_HRS_OVERNIGHT: 10,
    REST_HRS_OVERNIGHT: 14
  },
  BASE_GEAR: [
    { name: "🎒 Backpack", weight: 0.85 }, 
    { name: "📍 Stakes", weight: 0.08 },
    { name: "🕸️ Ground Sheet / Net", weight: 0.15 },
    { name: "🔦 Headlamp", weight: 0.06 }, 
    { name: "🩹 First Aid Kit", weight: 0.12 }, 
    { name: "💧 Water Filter", weight: 0.09 },
    { name: "🔋 Powerbank", weight: 0.22 }, 
    { name: "🧼 Microfiber Towel", weight: 0.04 },
    { name: "🪥 Toothbrush & Paste", weight: 0.03 }
  ]
};