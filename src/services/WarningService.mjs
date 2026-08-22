/**
 * WarningService: centralised mission alert + safety-score source-of-truth.
 *
 * Phase 21b ESM migration — 3 named exports: WarningService (consumed by
 * MissionPlanner.js + SituationReportPresenter.js + Client ScoreBadge),
 * getTripAdvice (legacy alias mirrored onto globalThis so classic-script
 * consumers reach it as a bare identifier), AdviceModules (per-hazard
 * check dictionary).
 *
 * 2 helpers kept MODULE-SCOPED (NOT exported): resolveColorKey,
 * getRandomULTip — internal to WarningService.getTripInsights. Keeping
 * them un-exported prevents the MIGRATED_FILES loop from polluting
 * globalThis with identifiers no consumer needs.
 *
 * Migration history:
 *   * AdviceEngine.js mirror retired in Phase 8b's legacy-`.js`-purge.
 *     This .mjs is the only on-disk copy; advice-content.tests.js reads
 *     it via fs.readFileSync (see the WARNING_SERVICE_PATH constant).
 *   * File renamed AdviceEngine.mjs → src/services/WarningService.mjs in the
 *     backend-rewires so the basename leads with the dominant exported
 *     surface. Follow: `git log --follow -- src/services/WarningService.mjs`.
 */

/**
 * WarningService: Centralized source of truth for all mission alerts,
 * severity levels, and safety score calculation.
 */
import { getThresholds } from '../utils/config-accessor.mjs';
import { MissionWindowService } from './MissionWindowService.mjs';
import { runContextualAdvisories } from './ContextualAdvisories.mjs';
import { THEME } from '../utils/Theme.mjs';

export const WarningService = {
  SEVERITY: {
    INFO: 0,
    ADVISORY: 1,
    CRITICAL: 2
  },

  getTripInsights(p) {
    let alerts = [];

    /**
     * Unified alert adder
     * @param {number} severity - 0: Info, 1: Advisory, 2: Critical
     * @param {boolean} isForecast - Whether the alert is derived from weather data
     */
    const add = (text, type, title, color, severity = 1, isForecast = false) => {
      alerts.push({ text, type, title, color, severity, isForecast });
    };

    // Use the exact durationHours passed in the context (which accounts for custom slider values)
    const durationHours = p.durationHours || MissionWindowService.getDurationHours(p.startDate, p.duration);

    const ctx = { ...(p.check || {}), ...p, durationHours, add };

    Object.values(AdviceModules).forEach(module => {
      try { module.check(ctx); } catch (e) { console.error(`Warning Module Error: ${e.message}`); }
    });

    // Contextual advisories (owned by the insights plugin, capped at 4 total).
    try {
      const contextual = runContextualAdvisories(ctx);
      alerts.push(...contextual);
    } catch (_) {}

    // Filter duplicates
    alerts = alerts.filter((v, i, a) => a.findIndex(t => (t.text === v.text && t.title === v.title)) === i);

    // Add the random UL tip
    const tip = getRandomULTip(); // No change here
    alerts.push({ ...tip, severity: this.SEVERITY.INFO, isForecast: false });

    // Calculate centralized Safety Score
    const score = this.calculateSafetyScore(alerts, p);

    return {
      alerts,
      score,
      // Direct subsets for UI components
      forecastAlerts: alerts.filter(a => a.isForecast),
      generalAlerts: alerts.filter(a => !a.isForecast),
      forecastSummary: this.summarizeAlerts(alerts.filter(a => a.isForecast), "WEATHER CONDITIONS"),
      generalSummary: this.summarizeAlerts(alerts.filter(a => !a.isForecast), "GENERAL ALERTS"),
      maxSeverity: Math.max(...alerts.map(a => a.severity), 0),
      maxForecastSeverity: Math.max(...alerts.filter(a => a.isForecast).map(a => a.severity), 0),
      maxGeneralSeverity: Math.max(...alerts.filter(a => !a.isForecast).map(a => a.severity), 0)
    };
  },

  /**
   * Formats a list of alerts into a standardized UI data object.
   * Serving as the single source of truth for hazard presentation across the app.
   */
  summarizeAlerts(alertList, label) {
    const meaningful = (alertList || []).filter(a => a.severity > 0).sort((a, b) => b.severity - a.severity); // Sort by severity descending
    const maxSev = meaningful.length > 0 ? Math.max(...meaningful.map(a => a.severity)) : 0;
    const uniqueTitles = [...new Set(meaningful.map(a => a.title))];

    const isCritical = maxSev === this.SEVERITY.CRITICAL;
    const isAdvisory = maxSev === this.SEVERITY.ADVISORY;

    const icon = isCritical ? '🚨' : '⚠️';
    const color = isCritical ? THEME.SEMANTIC.CRITICAL : THEME.SEMANTIC.WARNING;

    const alertClass = isCritical ? 'alert-critical' : (isAdvisory ? 'alert-advisory' : '');
    const animationClass = isCritical ? 'alert-blink-animation' : (isAdvisory ? 'alert-pulse-animation' : '');

    let badgeHtml = "";
    if (maxSev > 0) {
      badgeHtml = `<div class="vis-alert-pulse ${animationClass}" style="position: absolute; top: -6px; right: -6px; font-size: 14px; filter: drop-shadow(0 0 5px rgba(0,0,0,0.8)); z-index: 10;" title="${uniqueTitles.join(', ')}">${icon}</div>`;
    }

    let tooltipSection = "";
    if (uniqueTitles.length > 0) {
      // Include alertClass for thematic coloring, but exclude animationClass to keep the tooltip readable
      tooltipSection = `<div class="trip-alert-section ${alertClass}" style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed rgba(255,255,255,0.15); color: ${color}; font-size: 11px;">` +
                       `<b>${icon} ${label}:</b><br>${uniqueTitles.join(', ')}</div>`;
    }

    const shortHazardList = uniqueTitles.map(t => {
      const matchingAlert = meaningful.find(a => a.title === t);
      return `• <span style="color:${matchingAlert?.color || color};">${t}</span>`;
    }).join('\n');

    const snapshotHtml = maxSev > 0 ? `${icon}` : "";

    return { hasHazard: maxSev > 0, severity: maxSev, titles: uniqueTitles, hazardList: meaningful.map(a => `• <span style="color:${a.color};">${a.title}:</span> ${a.text}`).join('\n'), shortHazardList, badgeHtml, tooltipSection, snapshotHtml, color, icon, isCritical, isAdvisory, alertClass, animationClass };
  },

  /**
   * Specific threshold logic to attribute forecast hazards to specific day windows.
   */
  summarizeDayHazards(day, forecastAlerts, isHighIntensity) {
    const T = getThresholds();
    const relevant = (forecastAlerts || []).filter(a => {
      const title = a.title.toLowerCase();
      const dateLabel = day.dateLabel;

      // Filter out alerts belonging to other dates if date-tagged (for multi-day counting)
      const dateMatch = title.match(/\((\d{2}\/\d{2})\)/);
      if (dateMatch && dateMatch[1] !== dateLabel) return false;

      // NEW: Only summarize hazards that occurred WITHIN the mission window for this specific day
      const daySlots = (forecastAlerts.slots || []).filter(s => {
        const sDate = new Date(s.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
        return sDate === dateLabel;
      });

      // If no mission slots exist for this day (outside window), don't show hazards
      if (daySlots.length === 0) return false;

      const maxWind = Math.max(...daySlots.map(s => s.wind || 0));
      const maxRain = Math.max(...daySlots.map(s => s.rain || 0));
      // BUGFIX (falsy-0): `parseInt(s.feel) || 99` treated a genuine 0°C
      // minimum as "missing" (0 is falsy) and substituted 99, which made
      // `minFeel < THERMAL_ADVISORY_LOW` always false — exactly-freezing
      // days silently lost their cold hazard. Same class for maxTemp.
      const minFeel = Math.min(...daySlots.map(s => { const n = parseInt(s.feel, 10); return Number.isFinite(n) ? n : 99; }));
      const maxTemp = Math.max(...daySlots.map(s => { const n = parseInt(s.temp, 10); return Number.isFinite(n) ? n : -99; }));

      if (title.includes('wind') && maxWind >= T.WIND_ADVISORY) return true;
      if (title.includes('rain') && maxRain >= T.RAIN_ADVISORY) return true;
      if (title.includes('cold') || title.includes('freeze') || title.includes('chill')) {
        if (minFeel < T.THERMAL_ADVISORY_LOW) return true;
      }
      if (title.includes('heat') || title.includes('stroke') || title.includes('warm')) {
        const h = isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;
        if (maxTemp >= h) return true;
      }
      return false;
    });
    const summary = this.summarizeAlerts(relevant, "WEATHER CONDITIONS");
    summary.slots = forecastAlerts.slots; // Preserve slots for nested checks
    return summary;
  },

  calculateSafetyScore(alerts, p) {
    let scoreValue = 100;
    let explanation = "Base: 100\n";

    // Aligned penalties: Only forecast-based hazards impact the safety score.
    // General alerts (Night, Sleep Mode, Dogs, etc.) are informative but don't subtract points.
    alerts.forEach(a => {
      if (!a.isForecast) return;

      if (a.severity === this.SEVERITY.CRITICAL) {
        scoreValue -= 25;
        explanation += `• -25: ${a.title}\n`;
      } else if (a.severity === this.SEVERITY.ADVISORY) {
        scoreValue -= 8;
        explanation += `• -8: ${a.title}\n`;
      }
    });

    scoreValue = Math.max(0, Math.min(100, scoreValue));

    let color = THEME.PALETTE.GREEN;
    let label = "OPTIMAL";
    if (scoreValue < 60) { color = THEME.SEMANTIC.CRITICAL; label = "CRITICAL"; }
    else if (scoreValue < 85) { color = THEME.SEMANTIC.WARNING; label = "CAUTION"; }

    return {
      tripScore: scoreValue, // Maintain compatibility with Presenter
      value: scoreValue,
      color: color,
      label: label,
      generalAdvice: `SAFETY OUTLOOK: ${label}`,
      explanation: explanation,
      pulseClass: (scoreValue < 60) ? "vis-alert-pulse" : "",
      alertIcon: (scoreValue < 60) ? "⚠️ " : ""
    };
  }
};

// Legacy alias for internal compatibility (kept as a named export
// because the WeatherProcessingService.js classic-script consumer + any
// future API caller reference getTripAdvice as a bare identifier; the
// MIGRATED_FILES loop mirrors the export onto globalThis).
export const getTripAdvice = (p) => WarningService.getTripInsights(p).alerts;

export const AdviceModules = {
  ThermalAdvice: {
    check(ctx) {
      const T = getThresholds();
      const hThreshold = ctx.isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;

      // SINGLE SOURCE OF TRUTH: Analyze slots, not full days.
      const slots = ctx.weatherObj?.missionSlots || [];

      // Group extremes by date to avoid redundant alerts
      const dailyExtremes = {};
      slots.forEach(s => {
        const date = new Date(s.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
        if (!dailyExtremes[date]) dailyExtremes[date] = { minFeel: 99, maxTemp: -99 };
        dailyExtremes[date].minFeel = Math.min(dailyExtremes[date].minFeel, parseInt(s.feel));
        dailyExtremes[date].maxTemp = Math.max(dailyExtremes[date].maxTemp, parseInt(s.temp));
      });

      Object.entries(dailyExtremes).forEach(([dateLabel, extremes]) => {
        const f = extremes.minFeel;
        const t = extremes.maxTemp;
        const timeSuffix = ` (${dateLabel})`;

        if (f <= 0) {
          ctx.add(`RealFeel is ${f}°C on ${dateLabel}. Risk of rapid energy loss and cooling.`, 'warning', `🧊 COLD ALERT${timeSuffix}`, THEME.SEMANTIC.CRITICAL, 2, true);
        } else if (f < T.THERMAL_ADVISORY_LOW) {
          ctx.add(`RealFeel is ${f}°C on ${dateLabel}. Prepare static insulation for stops.`, 'weather', `❄️ COLD WARNING${timeSuffix}`, THEME.SEMANTIC.WARNING, 1, true);
        }

        if (t >= T.THERMAL_CRITICAL_HIGH) {
          ctx.add(`Extreme heat (${t}°C) on ${dateLabel}. High risk of exhaustion.`, "warning", `🌡️ EXTREME HEAT${timeSuffix}`, THEME.SEMANTIC.CRITICAL, 2, true);
        } else if (t >= hThreshold) {
          ctx.add(`High temperatures (${t}°C) on ${dateLabel} reaching advisory levels.`, "weather", `☀️ HEAT ADVISORY${timeSuffix}`, THEME.SEMANTIC.CAUTION, 1, true);
        }
      });

      // Mission-wide / Specific spot checks
      if (ctx.temp <= 10 && ctx.temp >= 6) ctx.add(`It's ${ctx.temp}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING', THEME.SEMANTIC.SUCCESS, 1, true);
      if (ctx.maxTemp >= hThreshold && (ctx.humidity || 0) >= 70) ctx.add("High intensity effort + humidity prevents sweat evaporation. Heat stroke risk.", "warning", "🌡️ HEAT STROKE", THEME.SEMANTIC.CRITICAL, 2, true);
    }
  },
  WindAdvice: {
    check(ctx) {
      const T = getThresholds();
      const slots = ctx.weatherObj?.missionSlots || [];

      const dailyMaxWind = {};
      slots.forEach(s => {
        const date = new Date(s.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
        dailyMaxWind[date] = Math.max(dailyMaxWind[date] || 0, parseInt(s.wind));
      });

      Object.entries(dailyMaxWind).forEach(([dateLabel, w]) => {
        const timeSuffix = ` (${dateLabel})`;
        if (w >= T.WIND_CRITICAL) {
          ctx.add(`Gale force winds (${w}km/h) on ${dateLabel}. Expect stability issues.`, 'warning', `🚩 WIND ALERT${timeSuffix}`, THEME.SEMANTIC.CRITICAL, 2, true);
        } else if (w >= T.WIND_ADVISORY) {
          ctx.add(`Moderate winds (${w}km/h) on ${dateLabel}. Wind-blocking layers recommended.`, 'weather', `🚩 WIND ALERT${timeSuffix}`, THEME.SEMANTIC.WARNING, 1, true);
        } else if (w >= 15) {
          ctx.add(`Breezy conditions (${w}km/h) on ${dateLabel}.`, 'weather', `🚩 BREEZY${timeSuffix}`, THEME.SEMANTIC.CAUTION, 1, true);
        }
      });
    }
  },
  RainAdvice: {
    check(ctx) {
      const slots = ctx.weatherObj?.missionSlots || [];
      const dailyRainIntensity = {};

      slots.forEach(s => {
        const date = new Date(s.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
        if (!dailyRainIntensity[date]) dailyRainIntensity[date] = { maxIntensity: 0, label: 'None' };
        if (s.rainIntensity > dailyRainIntensity[date].maxIntensity) {
          dailyRainIntensity[date].maxIntensity = s.rainIntensity;
          dailyRainIntensity[date].label = s.rainIntensityLabel;
        }
      });

      Object.entries(dailyRainIntensity).forEach(([dateLabel, rain]) => {
        const timeSuffix = ` (${dateLabel})`;
        if (rain.maxIntensity === 4) { // Extreme Rain
          ctx.add(`Extreme rain (${rain.label}) on ${dateLabel}. Waterproofing is critical.`, 'warning', `🌧️ EXTREME RAIN${timeSuffix}`, THEME.SEMANTIC.CRITICAL, 2, true);
        } else if (rain.maxIntensity === 3) { // Heavy Rain
          ctx.add(`Heavy rain (${rain.label}) on ${dateLabel}. Expect reduced visibility and wet conditions.`, 'weather', `🌧️ HEAVY RAIN${timeSuffix}`, THEME.SEMANTIC.CRITICAL, 2, true);
        } else if (rain.maxIntensity === 2) { // Moderate Rain
          ctx.add(`Moderate rain (${rain.label}) on ${dateLabel}. Consider waterproof layers.`, 'weather', `🌧️ MODERATE RAIN${timeSuffix}`, THEME.SEMANTIC.WARNING, 1, true);
        } else if (rain.maxIntensity === 1) { // Light Rain
          ctx.add(`Light rain (${rain.label}) on ${dateLabel}. Prepare for damp conditions.`, 'weather', `🌧️ LIGHT RAIN${timeSuffix}`, THEME.SEMANTIC.CAUTION, 1, true);
        }
      });
    }
  },
  PetAdvice: {
    check(ctx) {
      if (!ctx.dogComing) return;
      // Use maximum temperature for pet heat risk assessment
      const t = ctx.maxTemp || ctx.temp || 0;
      if (t > 30) ctx.add("Asphalt is likely >45°C. Do the '7-second hand test' for paws.", "dog", "🐾 PAW SAFETY", THEME.PALETTE.ORANGE, 1, true);
      if (t >= 32) {
        ctx.add("Pets are highly susceptible to heatstroke as they rely on panting to cool down. Limit output and prioritize water and deep shade.", "dog", "🐾 PET HEAT RISK", THEME.SEMANTIC.CRITICAL, 2, true);
      }
    }
  },
  DogRunningAdvice: {
    check(ctx) {
      if (!ctx.dogComing || !(ctx.activity || "").toLowerCase().includes("run")) return;

      const slots = ctx.weatherObj?.missionSlots || [];
      // BUGFIX (falsy-0): the `parseInt(ctx.feel) || ctx.temp` fallback
      // treated a real 0°C RealFeel as "missing" and substituted the air
      // temperature — a 0°C run day could be mis-graded. Parse NaN-aware,
      // and fall back to the ctx-level value only when NO slot has a finite
      // feel (never report PERFECT on entirely missing data).
      const fallbackFeel = (() => { const n = parseInt(ctx.feel, 10); return Number.isFinite(n) ? n : (ctx.temp || 0); })();
      const f = slots.length > 0
        ? (() => { const vals = slots.map(s => parseInt(s.feel, 10)).filter(Number.isFinite); return vals.length > 0 ? Math.max(...vals) : fallbackFeel; })()
        : fallbackFeel;
      const h = slots.length > 0 ? Math.max(...slots.map(s => s.humidity || 0)) : (ctx.humidity || 0);

      const humAlert = (h >= 70 && f >= 18) ? " ⚠️ High humidity detected; panting is less effective, significantly increasing heatstroke risk." : "";

      if (f < 16) {
        ctx.add("Ideal RealFeel conditions for a run.", "dog", "🐾 PERFECT", THEME.PALETTE.GREEN, 0, true);
      } else if (f < 20) {
        ctx.add(`Completely fine, but pay close attention.${humAlert} Bring water and slow the pace slightly.`, "dog", "🐾 MODERATE CAUTION", THEME.PALETTE.ORANGE, 1, true);
      } else if (f < 24) {
        const msg = h >= 70 ? "HUMIDITY WARNING: Panting is ineffective at this level." : "This is the absolute ceiling.";
        ctx.add(`${msg} Drop the intensity, stick strictly to shade/grass, and keep it short.`, "dog", "🐾 HIGH RISK", THEME.SEMANTIC.CRITICAL, 2, true);
      } else {
        ctx.add(`Dangerously high RealFeel (${f}°C). Do not run. Swap the run for a calm, shady walk, or do indoor mental games instead.`, "dog", "🐾 DANGER ZONE", THEME.SEMANTIC.CRITICAL, 2, true);
      }
    }
  },
  DogCyclingAdvice: {
    check(ctx) {
      if (!ctx.dogComing || !(ctx.activity || "").toLowerCase().includes("cycl")) return;

      const slots = ctx.weatherObj?.missionSlots || [];
      // BUGFIX (falsy-0): the `parseInt(ctx.feel) || ctx.temp` fallback
      // treated a real 0°C RealFeel as "missing" and substituted the air
      // temperature — a 0°C run day could be mis-graded. Parse NaN-aware,
      // and fall back to the ctx-level value only when NO slot has a finite
      // feel (never report PERFECT on entirely missing data).
      const fallbackFeel = (() => { const n = parseInt(ctx.feel, 10); return Number.isFinite(n) ? n : (ctx.temp || 0); })();
      const f = slots.length > 0
        ? (() => { const vals = slots.map(s => parseInt(s.feel, 10)).filter(Number.isFinite); return vals.length > 0 ? Math.max(...vals) : fallbackFeel; })()
        : fallbackFeel;
      const h = slots.length > 0 ? Math.max(...slots.map(s => s.humidity || 0)) : (ctx.humidity || 0);

      const humAlert = (h >= 70 && f >= 18) ? " ⚠️ High humidity detected; panting is less effective, significantly increasing heatstroke risk." : "";

      if (f < 16) {
        ctx.add("Ideal RealFeel conditions for cycling with your dog.", "dog", "🐾 PERFECT", THEME.PALETTE.GREEN, 0, true);
      } else if (f < 20) {
        ctx.add(`Completely fine for cycling, but pay close attention.${humAlert} Bring water and slow the pace slightly.`, "dog", "🐾 MODERATE CAUTION", THEME.PALETTE.ORANGE, 1, true);
      } else if (f < 24) {
        const msg = h >= 70 ? "HUMIDITY WARNING: High heatstroke risk due to ineffective panting." : "This is the absolute ceiling for cycling.";
        ctx.add(`${msg} Drop the intensity, stick strictly to shade/grass, and keep it short.`, "dog", "🐾 HIGH RISK", THEME.SEMANTIC.CRITICAL, 2, true);
      } else {
        ctx.add(`Dangerously high RealFeel (${f}°C). Do not cycle. Swap the ride for a calm, shady walk, or do indoor mental games instead.`, "dog", "🐾 DANGER ZONE", THEME.SEMANTIC.CRITICAL, 2, true);
      }
    }
  },
  SafetyAdvice: {
    check(ctx) {
      if (ctx.durationHours <= 6 && ctx.isNight) ctx.add("Trip starting after dark. Verify GPS tracks.", "warning", "🔦 NIGHT NAVIGATION", THEME.SEMANTIC.WARNING, 1, false);
    }
  },
  VisibilityAdvice: {
    check(ctx) {
      if (ctx.isLowVisibility) {
        ctx.add("Fog or mist detected. Navigation and pace will be impacted. Ensure active lighting is ready.", "warning", "🌫️ VISIBILITY", THEME.SEMANTIC.WARNING, 1, true);
      }
    }
  },
  TerrainAdvice: {
    check(ctx) {
      if (ctx.weatherObj && ctx.weatherObj.recentRain) {
        const isCycling = (ctx.activity || "").toLowerCase().includes("cycl");
        const hazard = isCycling ? "Slippery tarmac & Muddy trails" : "Muddy trails";
        ctx.add(`${hazard} detected from recent rain. Expect slower pace and adjust your planning accordingly.`, 'warning', '🛡️ GEAR & PREP', THEME.SEMANTIC.WARNING, 1, true);
      }
    }
  },
  SleepAdvice: {
    check(ctx) {
      if (ctx.durationHours >= 18 && ctx.sleepMode === SLEEP_MODE_ULTRALIGHT) {
        ctx.addFromDictionary("sleep_ultralight_long");
      }
    }
  },
  FootwearAdvice: {
    check(ctx) {
      if (ctx.targetTemp < 10) {
        ctx.addFromDictionary("footwear_cold");
      }
    }
  },
  UVAdvice: {
    check(ctx) {
      const T = getThresholds();
      const slots = ctx.weatherObj?.missionSlots || [];

      const dailyMaxUvi = {};
      slots.forEach(s => {
        const date = new Date(s.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
        dailyMaxUvi[date] = Math.max(dailyMaxUvi[date] || 0, s.uvi || 0);
      });

      Object.entries(dailyMaxUvi).forEach(([dateLabel, uvi]) => {
        const timeSuffix = ` (${dateLabel})`;
        if (uvi >= 8) {
          ctx.add(`Extreme UV levels on ${dateLabel}. Technical layers and SPF 50+ critical.`, "weather", `☀️ UV PROTECTION${timeSuffix}`, THEME.SEMANTIC.CRITICAL, 2, true);
        } else if (uvi >= 5) {
          ctx.add(`Moderate UV exposure on ${dateLabel}. Eye protection recommended.`, "weather", `🕶️ SUN SAFETY${timeSuffix}`, THEME.SEMANTIC.CAUTION, 1, true);
        }
      });
    }
  },
  TechnicalAdvice: {
    check(ctx) {
      const isAero = (ctx.activity || "").toLowerCase().match(/run|cycl/);
      if (isAero && ctx.maxRain >= 20) {
        ctx.add("Rain increases chafe risk during active segments. Apply anti-chafe balm before starting.", "warning", "🏃 CHAFE ALERT", THEME.SEMANTIC.WARNING, 1, true);
      }
      if ((ctx.activity || "").toLowerCase().includes("cycl") && ctx.maxWind >= 30) {
        ctx.add("High winds create instability on bikes. Maintain a firm grip and reduce speed on exposed descents.", "warning", "🚴 CYCLING STABILITY", THEME.SEMANTIC.WARNING, 1, true);
      }
    }
  },
  IntensityAdvice: {
    check(ctx) {
      if (ctx.isHighIntensity) {
        ctx.addFromDictionary("intensity_high");
      }
    }
  },
  CampingAdvice: {
    check(ctx) {
      if (ctx.durationHours < 18) return;
      if (ctx.maxRain >= 40) {
        ctx.add("Heavy rain predicted. Avoid camping in depressions or near river banks to prevent flooding/drainage issues.", "warning", "⛺ SITE SELECTION", THEME.SEMANTIC.WARNING, 1, true);
      }
      if (ctx.targetTemp < 5) {
        ctx.add("Cold night: Keep electronics and water filters inside your quilt/sleeping bag to prevent battery drain or freezing damage.", "tip", "🔋 COLD PROTECTION", THEME.SEMANTIC.SUCCESS, 0, true);
      }
      if (ctx.recentRain && ctx.durationHours >= 18) {
        ctx.add("Recent rain increases ground saturation. Expect soft ground, reduced stake holding power, and potential for pooling.", "warning", "💦 GROUND SATURATION", THEME.SEMANTIC.WARNING, 1, true);
      }
    }
  },

  NavigationAdvice: {
    check(ctx) {
      const pool = [];
      if (ctx.durationHours > 6) { //
        ctx.add("Always carry a physical map and compass, and know how to use them. It's a great backup for electronics.", "tip", "🌍 CLASSIC NAVIGATION", THEME.SEMANTIC.SUCCESS);
        ctx.add("Ensure your GPS device or phone is fully charged and has offline maps downloaded for your route.", "tip", "📱 DIGITAL NAVIGATION", THEME.SEMANTIC.SUCCESS);
        pool.push({ text: "Always carry a physical map and compass, and know how to use them. It's a great backup for electronics.", type: "tip", title: "🌍 CLASSIC NAVIGATION", color: THEME.SEMANTIC.SUCCESS });
        pool.push({ text: "Ensure your GPS device or phone is fully charged and has offline maps downloaded for your route.", type: "tip", title: "📱 DIGITAL NAVIGATION", color: THEME.SEMANTIC.SUCCESS });
      }
      if (ctx.isNight) { //
        ctx.add("Evening navigation is challenging. Confirm your route and landmarks before dark. Use a headlamp with a red-light mode.", "warning", "🔦 EVENING NAVIGATION", THEME.SEMANTIC.WARNING);
      }
      if (ctx.isNight) pool.push({ text: "Evening navigation is challenging. Confirm your route and landmarks before dark. Use a headlamp with a red-light mode.", type: "warning", title: "🔦 EVENING NAVIGATION", color: THEME.SEMANTIC.WARNING });

      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  TacticalGearAdvice: {
    check(ctx) {
      if (ctx.durationHours < 18) return; // Only for overnight trips
      const pool = [
        { text: "Cold soaking saves weight by eliminating stove/fuel, but manage flavor fatigue on long trips.", type: "tip", title: "❄️ COLD SOAKING", color: THEME.SEMANTIC.SUCCESS },
        { text: "Manage condensation: Maintain airflow through your shelter even in cold weather.", type: "tip", title: "💧 CONDENSATION", color: THEME.SEMANTIC.SUCCESS },
        { text: "Adjust your pack straps every hour to shift the weight between shoulders and hips.", type: "tip", title: "🎒 PACK ADJUSTMENT", color: THEME.SEMANTIC.SUCCESS },
        { text: "Keep a dedicated 'dry set' of clothes for camp only to ensure you stay warm and comfortable.", type: "warning", title: "🛡️ THERMAL COMFORT", color: THEME.SEMANTIC.WARNING },
        { text: "Loosen your shoes during breaks to allow feet to swell and reduce blister risk.", type: "tip", title: "👟 FOOT RELIEF", color: THEME.SEMANTIC.SUCCESS },
        { text: "Sil-nylon shelters sag when wet. Re-tension your guy lines before bed during rain.", type: "tip", title: "⛺ FABRIC TENSION", color: THEME.SEMANTIC.SUCCESS }
      ];
      // Select 2 random tactical insights
      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  FieldRepairAdvice: {
    check(ctx) {
      if (ctx.durationHours < 18) return; // Only for multi-day/overnight missions
      const pool = [
        { text: "Carry a small strip of Tenacious Tape for instant field repairs on shells, quilts, or sleeping pads.", type: "tip", title: "🩹 INSTANT PATCH", color: THEME.SEMANTIC.SUCCESS },
        { text: "A needle and a few feet of high-strength thread can save a trip if a strap or seam fails.", type: "tip", title: "🧵 SEWING KIT", color: THEME.SEMANTIC.SUCCESS },
        { text: "Include a spare buckle or cord lock in your repair kit to mitigate critical hardware failure.", type: "tip", title: "⚙️ SPARE PARTS", color: THEME.SEMANTIC.SUCCESS },
        { text: "If your water filter flow slows down, try back-flushing it in the field to restore output.", type: "tip", title: "💧 FILTER CARE", color: THEME.SEMANTIC.SUCCESS },
        { text: "Clean your stove burner with a small wire or needle if the flame becomes inconsistent.", type: "tip", title: "🔥 STOVE CARE", color: THEME.SEMANTIC.SUCCESS },
        { text: "Carry a small tube of Seam Grip for permanent repairs once you have a dry window.", type: "tip", title: "🛡️ PERMANENT FIX", color: THEME.SEMANTIC.SUCCESS }
      ];
      // Select 2 random maintenance insights
      pool.sort(() => 0.5 - Math.random()).slice(0, 2).forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },
  NutritionAdvice: {
    check(ctx) {
      if (ctx.targetTemp >= 30) { //
        ctx.addFromDictionary("nutrition_high_heat", { targetTemp: ctx.targetTemp });
      }
      if (ctx.targetTemp < 5 && ctx.durationHours >= 18) { //
        ctx.addFromDictionary("nutrition_extreme_cold_long", { targetTemp: ctx.targetTemp, durationHours: ctx.durationHours });
      }
    }
  }
};

/**
 * Resolves a dotted-path color key (e.g. "SEMANTIC.HIGHLIGHT", "PALETTE.ORANGE")
 * into the matching THEME value. Returns THEME.SEMANTIC.HIGHLIGHT if the key is
 * missing, not a string, or the path doesn't resolve — so the tip always has a
 * valid color even if advice-content.js adds a new key before this function
 * learns about it.
 */
function resolveColorKey(key) {
  if (!key || typeof key !== 'string') return THEME.SEMANTIC.HIGHLIGHT;
  const parts = key.split('.');
  let v = THEME;
  for (const p of parts) {
    if (v && typeof v === 'object' && p in v) v = v[p];
    else return THEME.SEMANTIC.HIGHLIGHT;
  }
  return v;
}

function getRandomULTip() {
  // Tips live in `fixtures/advice-content.json5` — add/remove/edit without
  // touching this file. The build script (`server/build-html.js →
  // inlineAdviceContentConfig`) injects the parsed object into every
  // served page as `<script>window.ADVICE_CONTENT = {...};</script>`, so
  // the bare `ADVICE_CONTENT` global resolves to it. We resolve via
  // `window.ADVICE_CONTENT` first (explicit source-of-truth) and then
  // fall back to the bare global — the latter matters for Node.js test
  // rigs (where `window` is undefined) and for any future path that
  // declares the global without going through `window.`. The hard-coded
  // fallback below only fires if BOTH lookups miss — i.e. the build
  // script's injection was skipped or the page is running without the
  // inlined bundle. NOTE: the fallback's `[["…"]]` nested-array shape
  // is preserved from the original advice-content.js for byte-for-byte
  // parity — a follow-up refactor can flatten it without changing the
  // build path.
  const _AC = (typeof window !== "undefined" && window.ADVICE_CONTENT)
            || (typeof ADVICE_CONTENT !== "undefined" ? ADVICE_CONTENT : null);
  const tips = (_AC && Array.isArray(_AC.ul_tips) && _AC.ul_tips.length > 0)
    ? _AC.ul_tips
    : [
    ["Always tell someone your route and expected return time."],
  ];
  const _meta = (_AC && _AC.ul_tips_meta) || {};
  return {
    text: tips[Math.floor(Math.random() * tips.length)],
    type: _meta.type || 'tip',
    title: _meta.title || '🚀 RANDOM TIP',
    color: _meta.color_key ? resolveColorKey(_meta.color_key) : (_meta.color || THEME.SEMANTIC.HIGHLIGHT)
  };
}
