/**
 * ADVICE_CONTENT — Single source of truth for advice copy + tip pools.
 *
 * This is the bridge between editable runtime content and AdviceEngine.js.
 * Logic (gating, country/season checks, slot iteration) stays in JS.
 * Copy, severity, color metadata, and tip pools live here.
 *
 * ────────────────────────────────────────────────────────────────────────
 * SCHEMA CHEAT SHEET  (read this before editing)
 * ────────────────────────────────────────────────────────────────────────
 *
 * Severity:
 *   0 = Info        (background flavor, never appears in critical banner)
 *   1 = Advisory    (single source of truth for "advisory/warning" alerts)
 *   2 = Critical    (urgent, red, gets the blinking 🚨 badge)
 *
 * isForecast:
 *   true  → alert is derived from weather data (counted as a forecast alert)
 *   false → context/general alert (gear, nutrition, country, etc.)
 *
 * Color resolution (in priority order):
 *   1. entry.color        — raw hex string (e.g. "#e67e22"), wins if set
 *   2. entry.color_key    — dotted reference into THEME (e.g. "SEMANTIC.WARNING")
 *                           Resolved at runtime via resolveColorKey().
 *                           Falls back to THEME.SEMANTIC.INFO (#3498db) silently.
 *
 * Placeholders in `text`:
 *   Use {varName} tokens. Plug them in via ctx.addFromDictionary(key, vars).
 *   Example:
 *     text: "Target temp {targetTemp}°C for {durationHours}h."
 *     ctx.addFromDictionary('my_key', { targetTemp: ctx.targetTemp, durationHours: ctx.durationHours });
 *   Missing vars: the literal {varName} token is kept in the alert text
 *   (so editors notice typos immediately instead of silently swallowing).
 *
 * ────────────────────────────────────────────────────────────────────────
 * EDITING TIPS
 * ────────────────────────────────────────────────────────────────────────
 *   • Adding a new alert? Pick a flat snake_case key (e.g. footwear_wet).
 *   • Keep keys descriptive enough that grepping the code base finds them.
 *   • Group entries with a blank line + a `// — region —` comment.
 *   • Never delete a key without grepping AdviceEngine.js first.
 *   • Test with:   node --check advice-content.js
 *                  node --check AdviceEngine.js
 *
 * ────────────────────────────────────────────────────────────────────────
 */
const ADVICE_CONTENT = {
  // ─── Random UL Tip Pool ────────────────────────────────────────────────
  // One of these strings is sampled at random per trip and surfaced as a
  // flavor tip. Pure copy — the picker lives in getRandomULTip().
  ul_tips_meta: {
    title: "🚀 RANDOM TIP",
    color_key: "SEMANTIC.HIGHLIGHT",
    type: "tip"
  },

  ul_tips: [
    "Smartwater bottles are the UL standard for weight and durability.",
    "Ditch heavy dry bags for Ziploc freezer bags or Nylofume pack liners.",
    "Cutting your toothbrush handle in half saves weight and pack space.",
    "Digitize your maps and guidebooks to save paper weight on long trips.",
    "Cold-soaking food avoids carrying a stove, fuel, and pot.",
    "A bandana or buff doubles as a towel, pillowcase, or extra neck warmth.",
    "Wear your puffy while setting up camp to trap heat while you're static.",
    "Trail runners dry much faster than waterproof boots after stream crossings.",
    "Focus weight savings on the Big Three: pack, shelter, and sleep system.",
    "Shake your quilt before bed to maximize loft and warmth.",
    "Keep your rain shell in an outside pocket for instant deployment.",
    "Tape hotspots immediately — don't wait for a blister to form.",
    "Always tell someone your route and expected return time."
  ],

  // ─── Module: SleepAdvice ───────────────────────────────────────────────
  sleep_ultralight_long: {
    title: "🛌 SLEEP RISK",
    type: "warning",
    color_key: "SEMANTIC.WARNING",
    severity: 1,
    isForecast: false,
    text: "Ultralight sleep systems trade comfort and margin for weight. Monitor nighttime lows closely."
  },

  // ─── Module: FootwearAdvice ────────────────────────────────────────────
  footwear_cold: {
    title: "🧦 FOOT CARE",
    type: "clothing",
    color_key: "PALETTE.ORANGE",
    severity: 1,
    isForecast: false,
    text: "Thicker thermal socks can increase foot volume and friction. Monitor hotspots and consider using liners or anti-chafe balm to prevent blisters."
  },

  // ─── Module: IntensityAdvice ───────────────────────────────────────────
  intensity_high: {
    title: "⚡ EFFORT ALERT",
    type: "tip",
    color_key: "PALETTE.ORANGE",
    severity: 1,
    isForecast: false,
    text: "High intensity mission detected. Energy and hydration requirements are significantly higher — plan accordingly."
  },

  // ─── Module: NutritionAdvice ───────────────────────────────────────────
  // Both branches use ctx.targetTemp and ctx.durationHours in {var} placeholders.
  nutrition_high_heat: {
    title: "🥤 HYDRATION TACTICS",
    type: "nutrition",
    color_key: "SEMANTIC.INFO",
    severity: 1,
    isForecast: false,
    text: "Target temperature {targetTemp}°C accelerates electrolyte loss. Sip consistently rather than gulping, and match salt intake to water volume to avoid cramping."
  },
  nutrition_extreme_cold_long: {
    title: "❄️ COLD METABOLISM",
    type: "nutrition",
    color_key: "SEMANTIC.INFO",
    severity: 1,
    isForecast: false,
    text: "Target temperature {targetTemp}°C with {durationHours}h duration — your body burns extra fuel to maintain core temp while sleeping. Eat a high-fat snack right before bed."
  }
};
