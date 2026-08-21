/**
 * EnvironmentUtils: Centralized logic for astronomical and meteorological calculations.
 *
 * ── Phase 1C/1D: ESM migration ─────────────────────────────────────
 * Migrated from classic-script to ESM so it can be loaded via
 * `await import('./EnvironmentUtils.mjs')` in server.js (replacing
 * the legacy `vm.runInContext()` call). No GAS-only globals are
 * referenced. The IIFE-style `/* exported EnvironmentUtils *\/`
 * comment is dropped because ESM uses real exports.
 */
export const EnvironmentUtils = {
  /**
   * Standard math for calculating lunar phase (0-1) from a unix timestamp.
   * The calculation uses modulo operation to get the phase within a lunar cycle.
   * Delegates to LunarUtils for the canonical synodic-month model.
   * Accepts dt in seconds (legacy API). Converts to ms for the shared utility.
   * @param {number} dt - Unix timestamp in seconds representing the date and time
   * @returns {number} A value between 0 and 1 representing the lunar phase
   */
  calculateMoonPhase(dt) {
    // Fall back to legacy math if LunarUtils isn't loaded yet
    if (typeof window !== 'undefined' && window.LunarUtils && window.LunarUtils.lunarFrac) {
      return window.LunarUtils.lunarFrac(dt * 1000);
    }
    return (dt % 2551443) / 2551443;
  },

  /**
   * Returns a moon emoji based on the phase (0-1).
   * Delegates to LunarUtils for canonical glyph mapping.
   * @param {number} p - Lunar phase value between 0 and 1
   * @returns {string} Moon phase emoji
   */
  getMoonEmoji(p) {
    if (typeof window !== 'undefined' && window.LunarUtils && window.LunarUtils.lunarGlyph) {
      return window.LunarUtils.lunarGlyph(p);
    }
    if (p < 0.05 || p > 0.95) return "🌑";
    if (p < 0.25) return "🌒";
    if (p < 0.45) return "🌓";
    if (p < 0.55) return "🌕";
    if (p < 0.75) return "🌖";
    if (p < 0.95) return "🌘";
    return "🌑";
  },

  /**
   * Returns the standardized name of the moon phase.
   * Delegates to LunarUtils for canonical phase names.
   * @param {number} p - Lunar phase value between 0 and 1
   * @returns {string} Name of the moon phase
   */
  getMoonPhaseName(p) {
    if (typeof window !== 'undefined' && window.LunarUtils && window.LunarUtils.lunarPhaseName) {
      return window.LunarUtils.lunarPhaseName(p);
    }
    if (p < 0.05 || p > 0.95) return "New Moon";
    if (p < 0.25) return "Waxing Crescent";
    if (p < 0.45) return "First Quarter";
    if (p < 0.55) return "Full Moon";
    if (p < 0.75) return "Waning Gibbous";
    if (p < 0.95) return "Last Quarter";
    return "New Moon";
  },

  /**
   * Maps degrees to cardinal direction strings (N, NE, etc).
   * Converts wind direction in degrees to compass notation.
   * @param {number} deg - Direction in degrees (0-360)
   * @returns {string} Cardinal direction abbreviation
   */
  getCardinalDirection(deg) {
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round((deg || 0) / 45) % 8;
    return directions[idx];
  },

  /**
   * Calculates the lee (protected) side based on wind direction for site selection.
   * Determines the sheltered side of a structure or site based on wind direction.
   * @param {number} deg - Wind direction in degrees (0-360)
   * @returns {object} Object containing compass and full name of the lee side
   */
  getLeeSideContext(deg) {
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round((deg || 0) / 45) % 8;
    const leeIdx = (idx + 4) % 8;  // Adding 4 (180 degrees) to get opposite direction
    const compass = directions[leeIdx];
    const fullName = {
      'N': 'North', 'NE': 'North-East', 'E': 'East', 'SE': 'South-East',
      'S': 'South', 'SW': 'South-West', 'W': 'West', 'NW': 'North-West'
    }[compass];
    return { compass, fullName };
  },

  /**
   * Returns a central icon for celestial events.
   * Provides appropriate emoji for different types of astronomical events.
   * @param {string} type - Type of celestial event
   * @returns {string} Emoji representing the event type
   */
  getEventIcon(type) {
    switch(type) {
      case 'meteor': return '🌠';     // Shooting star
      case 'neo': return '☄️';       // Near Earth Object
      case 'eclipse': return '🌗';    // Eclipse (partial moon)
      case 'planet': return '🪐';    // Planet
      case 'moon': return '🌙';      // Moon
      default: return '🌟';          // Default star
    }
  },

  /**
   * Determines if the current phase represents high ambient night light.
   * Useful for determining visibility conditions during night activities.
   * @param {number} p - Lunar phase value between 0 and 1
   * @returns {boolean} True if phase indicates high ambient light
   */
  isHighAmbientLight(p) {
    return p > 0.4 && p <= 0.6;
  },

  /**
   * Approximates moonrise and moonset times based on phase.
   * Delegates to LunarUtils for canonical rise/set calculation.
   */
  getMoonTimes(phase) {
    if (typeof window !== 'undefined' && window.LunarUtils && window.LunarUtils.lunarRiseSet) {
      return window.LunarUtils.lunarRiseSet(phase);
    }
    const riseHour = (6 + (phase * 24)) % 24;
    const setHour = (riseHour + 12) % 24;
    const format = (h) => {
      const hh = Math.floor(h);
      const mm = Math.round((h - hh) * 60);
      return `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
    };
    return { moonrise: format(riseHour), moonset: format(setHour) };
  }
};

if (typeof globalThis !== 'undefined') {
  globalThis.EnvironmentUtils = EnvironmentUtils;
}
