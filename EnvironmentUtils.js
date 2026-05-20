/**
 * EnvironmentUtils: Centralized logic for astronomical and meteorological calculations.
 */
const EnvironmentUtils = {
  /**
   * Standard math for calculating lunar phase (0-1) from a unix timestamp.
   */
  calculateMoonPhase(dt) {
    return (dt % 2551443) / 2551443;
  },

  /**
   * Returns a moon emoji based on the phase (0-1).
   */
  getMoonEmoji(p) {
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
   */
  getMoonPhaseName(p) {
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
   */
  getCardinalDirection(deg) {
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round((deg || 0) / 45) % 8;
    return directions[idx];
  },

  /**
   * Calculates the lee (protected) side based on wind direction for site selection.
   */
  getLeeSideContext(deg) {
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round((deg || 0) / 45) % 8;
    const leeIdx = (idx + 4) % 8;
    const compass = directions[leeIdx];
    const fullName = {
      'N': 'North', 'NE': 'North-East', 'E': 'East', 'SE': 'South-East',
      'S': 'South', 'SW': 'South-West', 'W': 'West', 'NW': 'North-West'
    }[compass];
    return { compass, fullName };
  },

  /**
   * Returns a central icon for celestial events.
   */
  getEventIcon(type) {
    switch(type) {
      case 'meteor': return '🌠';
      case 'neo': return '☄️';
      case 'eclipse': return '🌗';
      case 'planet': return '🪐';
      case 'moon': return '🌙';
      default: return '🌟';
    }
  },

  /**
   * Determines if the current phase represents high ambient night light.
   */
  isHighAmbientLight(p) {
    return p > 0.4 && p <= 0.6;
  },

  /**
   * Approximates moonrise and moonset times based on phase.
   */
  getMoonTimes(phase) {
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