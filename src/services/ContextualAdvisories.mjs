/**
 * ContextualAdvisories — date/season/location-driven advice modules.
 *
 * Owned by the `insights` plugin. These are narrative advisories (not
 * sensor-driven thresholds), so they are gated by the insights toggle
 * and do NOT appear when plugin_insights is false.
 *
 * Consumers: WarningService.getTripInsights() imports and runs these
 * modules alongside the weather-specific modules (WeatherAdvice,
 * ThermalAdvice, PitchAdvice).
 *
 * Design goals:
 *   - Generic: no hardcoded country/region checks
 *   - Volume-capped: each module produces at most 1–2 alerts
 *   - Total cap: ContextualAdvisories produces at most 4 alerts per trip
 */

import { THEME } from '../utils/Theme.mjs';

const MAX_CONTEXTUAL_ALERTS = 4;

export const ContextualAdvisories = {
  pluginId: 'insights',

  TickAdvice: {
    check(ctx) {
      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth();
      if (month >= 2 && month <= 9 && (ctx.temp || 0) > 4) {
        ctx.add("Tick season is active in your area. Perform regular body checks and treat clothing with Permethrin if passing through brush or tall grass.", "warning", "🕷️ TICK ALERT", THEME.SEMANTIC.WARNING, 1, false);
      }
    }
  },

  RuralAdvisories: {
    check(ctx) {
      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth();
      const pool = [];

      // Agricultural / rural activity — broadly applicable
      const isHarvestMonth = [4, 5, 6, 7, 8, 9, 10].includes(month);
      if (isHarvestMonth) {
        pool.push({ text: "Rural areas may have active farming. Expect machinery on quiet roads and tracks — stay visible and give wide berth.", type: "rural", title: "🚜 RURAL ACTIVITY", color: THEME.PALETTE.TEAL });
      }

      // Livestock / guardian animals — universal concern
      pool.push({ text: "If you encounter livestock or guardian animals, stay calm, do not run, and slowly create distance. Close gates behind you.", type: "rural", title: "🐄 LIVESTOCK", color: THEME.PALETTE.TEAL });

      // Hunting season — Northern hemisphere generalisation (Oct–Feb)
      const isHuntingMonth = month >= 9 || month <= 1;
      if (isHuntingMonth) {
        pool.push({ text: "Hunting season may be active. Stay on established paths, wear bright visible clothing, and check local regulations before heading out.", type: "rural", title: "🏹 HUNTING SEASON", color: THEME.SEMANTIC.WARNING });
      }

      // Wildlife — generic
      const isActiveMonth = month >= 3 && month <= 10;
      if (isActiveMonth) {
        pool.push({ text: "Wildlife is active. Store food securely, keep a respectful distance, and follow local guidelines for encounters.", type: "rural", title: "🐾 WILDLIFE", color: THEME.SEMANTIC.SUCCESS });
      }

      // Pick at most 2 from the pool, honour the global cap
      const shuffled = pool.sort(() => 0.5 - Math.random());
      const take = shuffled.slice(0, 2);
      take.forEach(p => ctx.add(p.text, p.type, p.title));
    }
  },

  FloodAdvice: {
    check(ctx) {
      const date = new Date((ctx.dt || Date.now() / 1000) * 1000);
      const month = date.getMonth();

      const isFloodMonth = [2, 3, 4, 8, 9, 10].includes(month);
      const hasRain = (ctx.maxRain || 0) >= 40 || (ctx.weatherObj && ctx.weatherObj.recentRain);

      if (!isFloodMonth || !hasRain) return;

      ctx.add("Flash flood risk: Avoid camping in dry riverbeds or ravines. Storms upstream can cause sudden water surges.", "warning", "🌊 FLASH FLOOD ALERT", THEME.SEMANTIC.CRITICAL, 2, true);
    }
  }
};

/**
 * Runs all contextual advisory modules and enforces the total alert cap.
 * Returns the capped array of alerts to merge into the trip insights.
 */
export function runContextualAdvisories(ctx) {
  const alerts = [];
  const add = (text, type, title, color, severity, isForecast) => {
    alerts.push({ text, type, title, color, severity, isForecast, source: 'contextual' });
  };

  const wrapped = {
    add,
    dt: ctx.dt,
    temp: ctx.temp,
    maxRain: ctx.maxRain,
    weatherObj: ctx.weatherObj,
    isNight: ctx.isNight,
    cityInput: ctx.cityInput,
    durationHours: ctx.durationHours
  };

  Object.values(ContextualAdvisories).forEach(module => {
    if (module && typeof module.check === 'function') {
      try { module.check(wrapped); } catch (_) {}
    }
  });

  return alerts.slice(0, MAX_CONTEXTUAL_ALERTS);
}
