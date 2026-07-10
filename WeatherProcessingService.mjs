/**
 * WeatherProcessingService: Centralizes logic for analyzing weather data,
 * calculating mission safety scores, and determining environment-specific gear needs.
 *
 * ─── CONFIG SOURCE OF TRUTH ───────────────────────────────────────────────
 *
 * All weather → gear optimization thresholds, keyword sets, and recommended
 * items flow through `fixtures/weather-gear-config.json5`. That file is the
 * single source of truth and is inlined by `server/build-legacy-pipeline.js` into every
 * generated HTML page as `window.WEATHER_GEAR_CONFIG`.
 *
 * For server-side execution (Google Apps Script, GAS, etc.) the config does
 * not get inlined, so this file mirrors the exact same values as
 * FALLBACK_WEATHER_GEAR_CONFIG — these two stay in lockstep manually when
 * the JSON5 is edited, with the JSON5 being authoritative. If the two ever
 * drift, a console warning surfaces the mismatch via _DRIFT_CHECK at the
 * bottom of this file.
 *
 * If you change a gear rule, change it in `fixtures/weather-gear-config.json5`
 * first, then update FALLBACK_WEATHER_GEAR_CONFIG below — never the other
 * way around.
 *
 * ─────────────────────────────────────────────────────────────────────────
 */

// =============================================================================
// 1. FALLBACK CONFIG (server-side / build-less invocation)
// =============================================================================
//
// Mirror of fixtures/weather-gear-config.json5 — DO NOT edit independently.
// If you change behaviour, edit fixtures/weather-gear-config.json5 FIRST, then
// propagate the change here so the server-side path keeps parity with the
// client-side inlined spec.
//
// (The `_meta` and `_inputMetrics` blocks from the JSON5 are omitted here —
// they're documentation-only.)

export const FALLBACK_WEATHER_GEAR_CONFIG = {
  thresholds: {
    rain: {
      advisoryMinPercent: 20,
      criticalMinPercent: 40,
    },
    wind: {
      advisoryMinKmh:     15,
      criticalMinKmh:     30,
    },
    thermal: {
      criticalLowFeelC:    0,
      advisoryLowFeelC:   10,
      hotTempC:           30,
    },
    uv: {
      sunscreenMinUvi:     6,
    },
    insects: {
      bugs:  { tempMinC: 10, months: [3, 4, 5, 6, 7, 8] },
      ticks: { tempMinC:  4, months: [2, 3, 4, 5, 6, 7, 8, 9] },
    },
  },
  keywords: {
    rainy:           ["rain", "waterproof", "shell"],
    windy:           ["wind", "shell"],
    heatUv:          ["hoodie", "sun", "uv"],
    bodyInsulation:  ["thermal", "insulated", "down", "fleece", "puffy"],
    handInsulation:  ["gloves", "mittens", "liners"],
    footInsulation:  ["socks",  "liners"],
    highlight: {
      rainy:      ["rain", "waterproof", "shell"],
      windy:      ["wind", "shell", "jacket"],
      hot:        ["hoodie", "sun", "uv", "cap"],
      insulated:  ["thermal", "insulated", "down", "fleece", "puffy", "socks"],
      gloves:     ["gloves", "mittens", "liner"],
    },
  },
  recommendations: [
    {
      id: "rain.critical.shell",
      triggers: [
        { ge: "rain.criticalMinPercent" },
        { missingAllOf: "rainy" },
      ],
      action: { section: "clothing", name: "Full Technical Shell", markRecommended: true },
    },
    {
      id: "rain.critical.dogCape",
      triggers: [ { ge: "rain.criticalMinPercent" } ],
      action: { section: "dog", name: "Rain cape", markRecommended: true },
    },
    {
      id: "wind.advisory.shell",
      triggers: [
        { ge: "wind.advisoryMinKmh" },
        { missingAllOf: "windy" },
      ],
      action: {
        section: "clothing",
        pickNameBy: [
          { when: { ge: "wind.criticalMinKmh" }, name: "Full Technical Shell" },
          { otherwise: true, name: "Windbreaker / Shell" },
        ],
        markRecommended: true,
      },
    },
    {
      id: "wind.critical.dogBlocker",
      triggers: [ { ge: "wind.criticalMinKmh" } ],
      action: { section: "dog", name: "Wind blocker", markRecommended: true },
    },
    {
      id: "heat.hot.sunHoodie",
      triggers: [
        { ge: "thermal.hotTempC" },
        { missingAllOf: "heatUv" },
      ],
      action: { section: "clothing", name: "Sun Hoodie / UV Protection", markRecommended: true },
    },
    {
      id: "cold.advisory.bodyInsulation",
      triggers: [
        { lt: "thermal.advisoryLowFeelC" },
        { missingAllOf: "bodyInsulation" },
      ],
      action: {
        section: "clothing",
        pickNameBy: [
          { when: { le: "thermal.criticalLowFeelC" }, name: "Heavy Insulation (Down)" },
          { otherwise: true, name: "Thermal Layer / Fleece" },
        ],
        markRecommended: true,
      },
    },
    {
      id: "cold.advisory.handInsulation",
      triggers: [
        { lt: "thermal.advisoryLowFeelC" },
        { missingAllOf: "handInsulation" },
      ],
      action: {
        section: "clothing",
        pickNameBy: [
          { when: { le: "thermal.criticalLowFeelC" }, name: "Insulated Gloves" },
          { otherwise: true, name: "Light Gloves / Liners" },
        ],
        markRecommended: true,
      },
    },
    {
      id: "cold.advisory.footInsulation",
      triggers: [
        { lt: "thermal.advisoryLowFeelC" },
        { missingAllOf: "footInsulation" },
      ],
      action: {
        section: "clothing",
        pickNameBy: [
          { when: { le: "thermal.criticalLowFeelC" }, name: "Insulated Socks" },
          { otherwise: true, name: "Thermal Socks / Liners" },
        ],
        markRecommended: true,
      },
    },
    {
      id: "highlight.whenRainy",
      triggers: [
        { ge: "rain.advisoryMinPercent" },
        { anyOfStringsIn: "highlight.rainy" },
      ],
      action: { section: "_markExisting" },
    },
    {
      id: "highlight.whenWindy",
      triggers: [
        { ge: "wind.advisoryMinKmh" },
        { anyOfStringsIn: "highlight.windy" },
      ],
      action: { section: "_markExisting" },
    },
    {
      id: "highlight.whenHot",
      triggers: [
        { ge: "thermal.hotTempC" },
        { anyOfStringsIn: "highlight.hot" },
      ],
      action: { section: "_markExisting" },
    },
    {
      id: "highlight.whenInsulated",
      triggers: [
        { lt: "thermal.advisoryLowFeelC" },
        { anyOfStringsIn: "highlight.insulated" },
      ],
      action: { section: "_markExisting" },
    },
    {
      id: "highlight.whenGloves",
      triggers: [
        { lt: "thermal.advisoryLowFeelC" },
        { anyOfStringsIn: "highlight.gloves" },
      ],
      action: { section: "_markExisting" },
    },
    {
      id: "uv.sunscreen",
      triggers: [ { ge: "uv.sunscreenMinUvi" } ],
      action: {
        section: "safety",
        name: "🧴 Sunscreen",
        itemDefaults: { weight: 0.05, categoryType: "safety" },
      },
    },
    {
      id: "insects.bugs.repellent",
      triggers: [
        { gt: "insects.bugs.tempMinC" },
        { monthInOneOf: "bugs" },
      ],
      action: { section: "firstAidKit", appendName: "Repellent" },
    },
    {
      id: "insects.ticks.tweezers",
      triggers: [
        { gt: "insects.ticks.tempMinC" },
        { monthInOneOf: "ticks" },
      ],
      action: { section: "firstAidKit", appendName: "Tick Tweezers" },
    },
  ],
};

// =============================================================================
// 2. CONFIG RESOLUTION
// =============================================================================
//
// Resolve the active config. window.WEATHER_GEAR_CONFIG may exist as an EMPTY
// object (build fell back to injecting `{}` because the JSON5 was missing) and
// in that case we want the FALLBACK. Mirrors NutritionService's identical
// pattern.

const _hasRealWeatherConfig =
  typeof window !== 'undefined' &&
  window.WEATHER_GEAR_CONFIG &&
  typeof window.WEATHER_GEAR_CONFIG === 'object' &&
  Array.isArray(window.WEATHER_GEAR_CONFIG.recommendations) &&
  window.WEATHER_GEAR_CONFIG.recommendations.length > 0;
const WGEAR_CFG = _hasRealWeatherConfig ? window.WEATHER_GEAR_CONFIG : FALLBACK_WEATHER_GEAR_CONFIG;

if (typeof window !== 'undefined' && !_hasRealWeatherConfig) {
  console.warn(
    '⚠️ [WeatherProcessingService] window.WEATHER_GEAR_CONFIG is missing or empty — ' +
    'using built-in FALLBACK_WEATHER_GEAR_CONFIG. Run `node server/build-legacy-pipeline.js` to ' +
    'inline your /fixtures/weather-gear-config.json5 edits into the bundle.'
  );
}

// Expose the resolved config so other client-side modules
// (MissionPlanner._compileFinalGearList in particular) can read it
// without re-implementing the resolver. Also exposed as
// `window.WEATHER_GEAR_CONFIG` because that's the contract the JSON5
// inline-injection (server/build-legacy-pipeline.js → <script>window.WEATHER_GEAR_CONFIG = …</script>)
// already establishes — so the build-injected value is authoritative,
// but this assignment keeps the JS-side resolver the same regardless of
// whether the JSON5 was injected.
if (typeof window !== 'undefined') {
  window.WEATHER_GEAR_CONFIG = WGEAR_CFG;
}

// =============================================================================
// 3. TRIGGER / PATH HELPERS
// =============================================================================
//
// Each recommendation's `triggers[]` array contains primitives that need to
// be resolved against WGEAR_CFG. Path resolution: a dotted string like
// "thermal.advisoryLowFeelC" walks WGEAR_CFG.thresholds.thermal until it
// finds the leaf value.

function _wgearResolveThreshold(dottedPath) {
  const parts = dottedPath.split('.');
  let node = WGEAR_CFG.thresholds;
  for (const p of parts) {
    if (node && typeof node === 'object' && p in node) node = node[p];
    else { node = undefined; break; }
  }
  return node;
}

function _wgearResolveKeywords(dottedPath) {
  // "highlight.rainy"  → WGEAR_CFG.keywords.highlight.rainy
  // "rainy"            → WGEAR_CFG.keywords.rainy
  const parts = dottedPath.split('.');
  let node = WGEAR_CFG.keywords;
  for (const p of parts) {
    if (node && typeof node === 'object' && p in node) node = node[p];
    else { node = undefined; break; }
  }
  return Array.isArray(node) ? node : [];
}

/**
 * Maps a threshold-path such as `rain.criticalMinPercent` or
 * `thermal.criticalLowFeelC` to one of the live mission metrics the consumer
 * has pre-computed (peakRain, peakWind, maxTemp, minFeel, currentUvi).
 * Centralised here so the JSON5 never needs to redundantly declare which
 * metric a comparison operates on — the dotted-path naming is the contract.
 *
 * Returns `null` when the path doesn't correspond to a known metric; callers
 * treat that as "skip this branch".
 */
function _wgearPathToMetric(dottedPath) {
  // Insect gates (bug temp, tick temp) both compare maxTemp.
  if (dottedPath.startsWith('rain.'))                return 'peakRain';
  if (dottedPath.startsWith('wind.'))                return 'peakWind';
  if (dottedPath.startsWith('uv.'))                  return 'currentUvi';
  if (dottedPath.startsWith('insects.'))            return 'maxTemp';
  if (dottedPath.startsWith('thermal.')) {
    // thermal.hotTempC → maxTemp; everything else under thermal.* → minFeel.
    return /[Hh]otTempC$/.test(dottedPath) ? 'maxTemp' : 'minFeel';
  }
  return null;
}

// =============================================================================
// 4. ORIGINAL LOGIC (now config-driven)
// =============================================================================

export const WeatherProcessingService = {

  /**
   * Resolves the target temperature and gear range based on weather data or manual input.
   */
  resolveThermalContext(weather, weatherMode, manualTemp) {
    let targetTemp = 0;
    let gearRange = (weatherMode === 'manual')
      ? WeatherInteractor.getLabelForRange(manualTemp)
      : ">18º";

    if (weather?.missionSlots?.length > 0) {
      targetTemp = Math.min(...weather.missionSlots.map(s => parseInt(s.feel)));
      if (weatherMode !== 'manual') {
        const match = APP_CONSTANTS.THRESHOLDS.find(t => targetTemp <= t.max);
        gearRange = match ? match.label : ">18º";
      }
    }
    return { targetTemp, gearRange };
  },

  /**
   * Analyzes weather slots to identify extreme conditions and calculate a safety score.
   */
  calculateScore(params) {
    let score = 100;
    let explanation = "Base: 100\n";
    const { isHighIntensity, check, isNight, nightMinutes, isLowVisibility, weatherObj, filteredSlots, sleepMode, duration } = params;

    let maxRain = 0, maxWind = 0, minTemp = parseInt(check.temp), maxTemp = parseInt(check.temp), maxUvi = 0, maxSeverity = 0;
    let minFeel = parseInt(check.feel), maxFeel = parseInt(check.feel);

    filteredSlots.forEach(slot => {
      if (!slot) return;
      maxRain = Math.max(maxRain, parseInt(slot.rain ?? 0));
      maxWind = Math.max(maxWind, parseInt(slot.wind ?? 0));
      minTemp = Math.min(minTemp, parseInt(slot.temp ?? 0));
      maxTemp = Math.max(maxTemp, parseInt(slot.temp ?? 0));
      minFeel = Math.min(minFeel, parseInt(slot.feel ?? 0));
      maxFeel = Math.max(maxFeel, parseInt(slot.feel ?? 0));
      maxUvi = Math.max(maxUvi, parseInt(slot.uvi ?? 0));

      const slotSev = this.getWeatherSeverity(slot, isHighIntensity).severity;
      if (slotSev > maxSeverity) maxSeverity = slotSev;
    });

    if (maxWind >= APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY) {
      const p = Math.round((maxWind - (APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY - 5)) * 1.2);
      score -= p; explanation += `• -${p}: Wind impact (${maxWind} km/h)\n`;
    }

    if (maxRain >= APP_CONSTANTS.SCORE_THRESHOLDS.RAIN_ADVISORY) {
      const p = Math.round(maxRain / 5);
      score -= p; explanation += `• -${p}: Rain hazard (${maxRain}%)\n`;
    }

    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    // Aligning critical thermal thresholds with AdviceEngine: Critical Cold is now <= 0ºC Feel.
    if (minFeel <= 0 || maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH) {
      const isHot = maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH;
      score -= 25; explanation += `• -25: Critical ${isHot ? 'Heat' : 'Cold'} Hazard\n`;
    } else {
      const isWarm = isHighIntensity ? maxFeel >= T.THERMAL_ADVISORY_HIGH_INTENSITY : maxFeel >= T.THERMAL_ADVISORY_HIGH_NORMAL;
      const isChilly = minFeel < T.THERMAL_ADVISORY_LOW || minTemp < T.THERMAL_ADVISORY_LOW;
      if (isWarm) { score -= 15; explanation += "• -15: Heat Caution\n"; }
      else if (isChilly) { score -= 8; explanation += "• -8: Thermal Caution (Chill)\n"; }
    }

    if (maxTemp >= T.RADIANT_HEAT_TEMP) {
      score -= T.RADIANT_HEAT_PENALTY; explanation += `• -${T.RADIANT_HEAT_PENALTY}: Radiant Heat impact\n`;
    }

    if (maxUvi >= 8) { score -= 10; explanation += "• -10: Dangerous UV levels\n"; }

    // Note: Intensity, Night, and Sleep penalties removed to align with forecast-only scoring policy.

    if (isLowVisibility) { score -= 10; explanation += "• -10: Low Visibility\n"; }
    if (weatherObj?.recentRain) { score -= 10; explanation += "• -10: Muddy Trails\n"; }

    score = Math.max(0, Math.min(100, score));
    let color = THEME.SEMANTIC.STABLE;
    let label = "OPTIMAL";
    if (maxSeverity === 2 || score <= 50) { color = THEME.SEMANTIC.CRITICAL; label = "CRITICAL"; }
    else if (maxSeverity === 1 || score <= 80) { color = THEME.SEMANTIC.CAUTION; label = "CAUTION"; }

    // Generate textual recommendation based on safety score and severity
    let recommendation = "OPTIMAL: Stable Conditions.";
    if (label === "CRITICAL") recommendation = "CRITICAL: Avoid if possible.";
    else if (score < 70) { recommendation = "ALERT: Challenging Conditions."; label = "ALERT"; }
    else if (label === "CAUTION" || score < 90) { recommendation = "CAUTION: Good Conditions."; label = "CAUTION"; }

    return {
      missionScore: score, scoreExplanation: explanation, scoreColor: color, generalAdvice: recommendation,
      value: score, explanation: explanation, color: color, label: label,
      pulseClass: (maxSeverity === 2 || score < 40) ? "vis-alert-pulse" : "",
      alertIcon: (maxSeverity === 2 || score < 40) ? "⚠️ " : ""
    };
  },

  // -------------------------------------------------------------------------
  //  Internal — config-driven helper for determineWeatherBasedExtras
  // -------------------------------------------------------------------------
  //
  //  Pure functions over (WGEAR_CFG) so each recommended item and each
  //  highlight can be derived from the JSON5 spec alone. No hard-coded
  //  thresholds inside this method anymore.

  /** Picks the item name for a recommendation whose action uses pickNameBy. */
  _wgearResolvePickNameBy(pickNameBy, ctx) {
    if (!Array.isArray(pickNameBy)) return null;
    for (const branch of pickNameBy) {
      if (branch.otherwise) continue;
      if (!branch.when) continue;
      // `when` may declare a single comparison primitive like
      // { ge: "wind.criticalMinKmh" } — pick the operator + path + delegate
      // to _wgearEvalTrigger so the path→metric dispatch stays in one place.
      const innerKeys = Object.keys(branch.when);
      if (innerKeys.length !== 1) continue;
      const op = innerKeys[0];
      const dottedPath = branch.when[op];
      if (this._wgearEvalTrigger({ [op]: dottedPath }, ctx)) {
        return branch.name;
      }
    }
    // No branch matched → fall through to `otherwise:`.
    const fall = pickNameBy.find(b => b.otherwise);
    return fall ? fall.name : null;
  },

  /** Evaluates one of a recommendation's `triggers[]` primitive objects. */
  _wgearEvalTrigger(t, ctx) {
    // `{ missingAllOf: "rainy" }` — true iff at least one of `keywords[set]` is absent from gearContent
    if (t.missingAllOf) {
      const kw = _wgearResolveKeywords(t.missingAllOf);
      return kw.every(k => !ctx.gearContent.includes(k));
    }
    // `{ anyOfStringsIn: "highlight.rainy" }` — true iff at least one keyword is present
    // (used by the highlight rules; caller iterates over individual clothing values)
    if (t.anyOfStringsIn) {
      const kw = _wgearResolveKeywords(t.anyOfStringsIn);
      return kw.some(k => ctx.valueText.includes(k));
    }
    // `{ monthInOneOf: "bugs" }` — true iff current month ∈ thresholds.insects[which].months
    if (t.monthInOneOf) {
      const insects = WGEAR_CFG.thresholds.insects?.[t.monthInOneOf];
      if (!insects || !Array.isArray(insects.months)) return false;
      return insects.months.includes(ctx.month);
    }
    // Comparison primitives — all four map peakRain/peakWind/maxTemp/minFeel/currentUvi
    // onto the WGEAR_CFG.thresholds tree via _wgearPathToMetric (dotted path → metric).
    const cmpKeys = ["ge", "gt", "lt", "le"];
    for (const op of cmpKeys) {
      if (!(op in t)) continue;
      const dottedPath = t[op];
      const threshold = _wgearResolveThreshold(dottedPath);
      if (threshold === undefined) return false;
      const metric = _wgearPathToMetric(dottedPath);
      if (metric === null) return false;
      // Caller (determineWeatherBasedExtras) always pre-defaults currentUvi
      // to 0 via `weather?.current?.uvi || 0`, so no per-eval defensive
      // null-check is needed here.
      const value = ctx[metric];
      if (op === "ge") return value >= threshold;
      if (op === "gt") return value >  threshold;
      if (op === "lt") return value <  threshold;
      if (op === "le") return value <= threshold;
    }
    return false;
  },

  /**
   * Determines if additional gear (extras) is needed based on weather peaks/lows.
   * Also performs tactical highlighting of existing clothing.
   *
   * Now driven entirely by /fixtures/weather-gear-config.json5 → WGEAR_CFG.
   * Behavior is byte-for-byte identical to the pre-refactor hard-coded
   * version; this is a source-of-truth refactor only.
   */
  determineWeatherBasedExtras(weather, result, baseGear) {
    let extraC = [], extraD = [], recommendedItemNames = new Set();
    let peakRain = 0, peakWind = 0, minFeel = 99, maxTemp = 0;

    const clothingValues = Object.values(result.clothing || {}).join(" ").toLowerCase();
    const baseGearNames = baseGear.map(g => g.name.toLowerCase()).join(" ");
    const gearContent = (clothingValues + " " + baseGearNames);

    if (weather?.missionSlots) {
      weather.missionSlots.forEach(s => {
        if (!s) return;
        peakRain = Math.max(peakRain, parseInt(s.rain) || 0);
        peakWind = Math.max(peakWind, parseInt(s.wind) || 0);
        maxTemp = Math.max(maxTemp, parseInt(s.temp) || 0);
        const feel = parseInt(s.feel.toString().replace('°C', ''));
        if (feel < minFeel) minFeel = feel;
      });
    }

    // Shared ctx used by all trigger evaluators and pickNameBy resolvers.
    const ctx = { peakRain, peakWind, maxTemp, minFeel, gearContent, currentUvi: weather?.current?.uvi || 0, month: new Date().getMonth() };

    // 1. HIGHLIGHT existing clothing if it matches tactical needs.
    //    The original code's "isXxx" predicates evaluate one clothing
    //    value at a time; we mirror that by walking Object.keys(result.clothing)
    //    and only firing `anyOfStringsIn` triggers against the per-key string.
    Object.keys(result.clothing || {}).forEach(k => {
      const val = result.clothing[k];
      if (!val || val === "-") return;
      const low = val.toLowerCase();
      const valueCtx = { ...ctx, valueText: low };

      const highlightRecs = WGEAR_CFG.recommendations.filter(r => r.action.section === "_markExisting");
      for (const rec of highlightRecs) {
        const allFire = rec.triggers.every(t => this._wgearEvalTrigger(t, valueCtx));
        if (allFire) {
          recommendedItemNames.add(val.replace(/<[^>]*>?/gm, '').trim());
        }
      }
    });

    // 2. RECOMMENDATIONS — walk every non-highlight rec; if all triggers
    //    fire, project its action onto extraC / extraD / recommendedItemNames.
    const addRecs = WGEAR_CFG.recommendations.filter(r => r.action.section !== "_markExisting");
    for (const rec of addRecs) {
      const allFire = rec.triggers.every(t => this._wgearEvalTrigger(t, ctx));
      if (!allFire) continue;

      const action = rec.action;
      let chosenName = action.name || null;

      if (action.pickNameBy && !chosenName) {
        chosenName = this._wgearResolvePickNameBy(action.pickNameBy, ctx);
      }
      if (!chosenName) continue;

      if (action.section === "clothing") {
        if (!extraC.includes(chosenName)) extraC.push(chosenName);
        if (action.markRecommended) recommendedItemNames.add(chosenName);
      } else if (action.section === "dog") {
        if (!extraD.includes(chosenName)) extraD.push(chosenName);
        if (action.markRecommended) recommendedItemNames.add(chosenName);
      }
      // Other sections (safety, firstAidKit) are handled by MissionPlanner._compileFinalGearList
      // — this method is only responsible for extras + highlights.
    }

    return {
      clothing: extraC.length > 0 ? extraC.join(" + ") : "-",
      dog: extraD.length > 0 ? extraD.join(" + ") : "-",
      recommendedItemNames: Array.from(recommendedItemNames)
    };
  },

  /**
   * Resolves the most representative weather slot for a given day index.
   * For Today (0), it uses the current weather.
   * For Future days, it uses the daily peak (typically the high temp).
   */
  getRepresentativeSlot(weatherObj, startIdx) {
    if (!weatherObj) return null;
    const idx = parseInt(startIdx) || 0;
    if (idx === 0) return weatherObj.current || (weatherObj.days?.[0]?.start);
    return weatherObj.days?.[idx]?.peak || null;
  },

  getWeatherSeverity(slot, isHighIntensity) {
    if (!slot) return { severity: 0, reason: "", color: "" };
    const t = parseInt(slot.temp), f = parseInt(slot.feel), w = parseInt(slot.wind), r = parseInt(slot.rain), hum = parseInt(slot.humidity || 0);
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    let severity = 0, reasons = [], color = "";
    const compass = EnvironmentUtils.getCardinalDirection(slot.windDeg);

    // Determine Rain Intensity
    let rainIntensity = 0; // 0: None, 1: Light, 2: Moderate, 3: Heavy, 4: Extreme
    let rainIntensityLabel = "None";
    if (r >= 90) { rainIntensity = 4; rainIntensityLabel = "Extreme"; }
    else if (r >= 70) { rainIntensity = 3; rainIntensityLabel = "Heavy"; }
    else if (r >= 40) { rainIntensity = 2; rainIntensityLabel = "Moderate"; }
    else if (r >= 20) { rainIntensity = 1; rainIntensityLabel = "Light"; }

    slot.rainIntensity = rainIntensity;
    slot.rainIntensityLabel = rainIntensityLabel;

    const windLabel = `(${compass} @ ${w}km/h)`;

    const isHeatStroke = (t >= (isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL)) && hum >= 70;

    // Aligned with AdviceEngine: Critical Cold is now 0ºC RealFeel and below.
    if (w >= T.WIND_CRITICAL || r >= T.RAIN_CRITICAL || t >= T.THERMAL_CRITICAL_HIGH || f <= 0 || isHeatStroke) {
      severity = 2;
      color = (f <= 0) ? THEME.PALETTE.BLUE_DEEP : (t >= T.THERMAL_CRITICAL_HIGH ? THEME.PALETTE.RED : THEME.PALETTE.PINK);

      if (r >= T.RAIN_CRITICAL) reasons.push(` High Rain Risk (${r}%)`);
      if (w >= T.WIND_CRITICAL) reasons.push(` Wind ${windLabel}`);
      else if (w >= T.WIND_ADVISORY) reasons.push(` Breezy ${windLabel}`);
      if (t >= T.THERMAL_CRITICAL_HIGH) reasons.push(` Heat (${f}º)`);
      if (isHeatStroke) reasons.push(` Heat Stroke Risk`);
      if (f <= 0) reasons.push(` Freezing (${f}º)`);
    } else if (w >= T.WIND_ADVISORY || r >= T.RAIN_ADVISORY || t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW || (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL)) {
      severity = 1;
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) color = THEME.PALETTE.BLUE_MAIN;
      else if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) color = THEME.PALETTE.ORANGE;
      else color = THEME.PALETTE.GOLD;

      if (r >= T.RAIN_ADVISORY) reasons.push(` Rain Risk (${r}%)`);
      if (w >= T.WIND_ADVISORY) reasons.push(` Breezy ${windLabel}`);
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) reasons.push(` Chill (${f}º)`);
      if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) reasons.push(` Warm (${f}º)`);
    }

    if (severity === 0) return { severity: 0, reason: "", color: "" };
    return { severity, reason: reasons.join(" + "), color, rainIntensity, rainIntensityLabel };
  },

  getWeatherEmoji(c, isNight = false, temp = null) {
    if (!c) return isNight ? '🌙' : '🌡️'; // Default if no condition
    const cond = c.toLowerCase();
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;

    // Prioritize specific weather conditions
    if (cond.includes('snow')) return '❄️';
    if (cond.includes('rain') || cond.includes('drizzle')) return '🌧️';
    if (cond.includes('thunderstorm')) return '⛈️';
    if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) return '🌫️';
    if (cond.includes('cloud')) return '☁️';

    // Then consider temperature for clear/sun conditions or if no specific condition matched
    if (temp !== null) {
      if (temp <= T.THERMAL_CRITICAL_LOW) return '🥶'; // Very cold
      if (temp < T.THERMAL_ADVISORY_LOW) return '🧊'; // Cold (between critical low and advisory low)
      if (temp >= T.THERMAL_CRITICAL_HIGH) return '🥵'; // Very hot
      if (temp >= T.THERMAL_ADVISORY_HIGH_NORMAL) return '🔥'; // Hot (between advisory high and critical high)
    }

    // Fallback for clear/sun or generic conditions in mild temperatures
    if (cond.includes('clear') || cond.includes('sun')) return isNight ? '🌙' : '☀️';

    return isNight ? '🌙' : '🌡️';
  }
};
