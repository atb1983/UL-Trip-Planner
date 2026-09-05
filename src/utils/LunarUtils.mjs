/**
 * LunarUtils — Shared lunar / moon-phase math.
 * ==============================================
 *
 * Single source of truth for all moon-phase calculations across the app.
 * Exports named functions for ES module consumers AND registers
 * `window.LunarUtils` for GAS-based files (e.g. LunarForecastPanel.mjs)
 * that cannot use `import`.
 *
 * All values are derived from a synodic-month model (reference new moon
 * 2024-01-11T11:57Z, period 29.53059 days) so the panel is self-contained
 * and needs no server round-trip.
 *
 * Usage (ES module):
 *   import { lunarFrac, lunarIllum } from './LunarUtils.mjs';
 *
 * Usage (GAS / window global):
 *   var f = window.LunarUtils.lunarFrac(Date.now());
 */

// ── Constants ────────────────────────────────────────────────────────
var LUNAR_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
var LUNAR_REF_NEW_MOON = Date.UTC(2024, 0, 11, 11, 57, 0); // 2024-01-11T11:57Z
var LUNAR_SYNODIC_MS = 29.53059 * 24 * 3600 * 1000;

// Stargazing quality thresholds (shared across surfaces)
var STARGAZING_THRESHOLDS = { EXCELLENT: 85, GOOD: 65, FAIR: 40 };

// ── Core math ────────────────────────────────────────────────────────

/** Fractional age (0..1) of the moon at a given epoch ms. 0 = new, 0.5 = full. */
function lunarFrac(ms) {
  var f = ((ms - LUNAR_REF_NEW_MOON) % LUNAR_SYNODIC_MS) / LUNAR_SYNODIC_MS;
  if (f < 0) f += 1;
  return f;
}

/** Illumination percent (0..100) for a fractional age. */
function lunarIllum(frac) {
  return Math.round((1 - Math.cos(2 * Math.PI * frac)) / 2 * 100);
}

/** Phase name for a fractional age. */
function lunarPhaseName(frac) {
  var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
    'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
  return names[Math.round(frac * 8) % 8];
}

/** Emoji glyph for a fractional age. */
function lunarGlyph(frac) {
  var glyphs = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  return glyphs[Math.round(frac * 8) % 8];
}

/** Short CSS-ish phase class name for the mini strip cells. */
function lunarCellClass(frac) {
  var classes = ['new', 'wax-cres', 'first-q', 'wax-gib', 'full', 'wan-gib', 'last-q', 'wan-cres'];
  return classes[Math.round(frac * 8) % 8];
}

/** Background tint for a strip cell based on illumination. */
function lunarCellBg(illum) {
  // brighter = lighter fill; new-moon = dark accent.
  // Uses --lunar-cell-bg token (slate-200 fallback for legacy browsers).
  var a = 0.10 + (illum / 100) * 0.55;
  return 'color-mix(in srgb, var(--lunar-cell-bg, rgb(226,232,240)) ' + Math.round(a * 100) + '%, transparent)';
}

// ── Date helpers ─────────────────────────────────────────────────────

/** Format a Date as a compact month-abbr + day label (e.g. "Aug 12"). */
function lunarDateLabel(d) {
  return LUNAR_MONTHS[d.getMonth()] + ' ' + d.getDate();
}

// ── New/Full moon computators ────────────────────────────────────────

/**
 * Compute the next N New-Moon dates from now (best dark-sky windows).
 * @returns {Array<Date>}
 */
function lunarNextNewMoons(count) {
  var out = [];
  var cyclesSince = (Date.now() - LUNAR_REF_NEW_MOON) / LUNAR_SYNODIC_MS;
  var nextCycle = Math.ceil(cyclesSince);
  for (var i = 0; i < count; i++) {
    out.push(new Date(LUNAR_REF_NEW_MOON + (nextCycle + i) * LUNAR_SYNODIC_MS));
  }
  return out;
}

/** Next full-moon date from now. */
function lunarNextFullMoon() {
  var cyclesSince = (Date.now() - LUNAR_REF_NEW_MOON) / LUNAR_SYNODIC_MS;
  var cycleFrac = cyclesSince - Math.floor(cyclesSince);
  var nextFullCycle = Math.floor(cyclesSince) + (cycleFrac > 0.5 ? 1.5 : 0.5);
  return new Date(LUNAR_REF_NEW_MOON + nextFullCycle * LUNAR_SYNODIC_MS);
}

// ── Display helpers ──────────────────────────────────────────────────

/** Range label for a dark-sky window centred on a new moon (±2 nights). */
function lunarWindowLabel(newMoon) {
  var start = new Date(newMoon.getTime() - 2 * 86400000);
  var end = new Date(newMoon.getTime() + 2 * 86400000);
  if (start.getMonth() === end.getMonth()) {
    return LUNAR_MONTHS[start.getMonth()] + ' ' + start.getDate() + '\u2013' + end.getDate();
  }
  return lunarDateLabel(start) + ' \u2013 ' + lunarDateLabel(end);
}

/**
 * Stargazing quality score (0–100) based on illumination.
 * Lower illumination = better stargazing.
 */
function stargazingQuality(illum) {
  return 100 - illum;
}

/**
 * Stargazing quality label based on illumination.
 * Returns { label, color } with human-readable rating.
 */
function stargazingLabel(illum) {
  if (illum <= 20) return { label: 'Excellent', color: 'var(--success,#10b981)' };
  if (illum <= 40) return { label: 'Good', color: 'var(--accent,#06b6d4)' };
  if (illum <= 65) return { label: 'Fair', color: 'var(--warning,#f59e0b)' };
  return { label: 'Poor', color: 'var(--critical,#ef4444)' };
}

/**
 * Night-hiking / visibility hint based on illumination.
 */
function lunarHint(illum) {
  return illum >= 60
    ? 'Bright moonlight — great for night hiking'
    : (illum <= 20
      ? 'Dark skies — ideal for stargazing & astrophotography'
      : 'Partial moonlight — mixed visibility conditions');
}

/**
 * Approximate moonrise and moonset times based on fractional age.
 * Returns { moonrise: string, moonset: string } in "HH:MM" format.
 */
function _formatLunarTime(hours) {
  var normalized = ((hours % 24) + 24) % 24;
  var totalMinutes = Math.round(normalized * 60) % (24 * 60);
  return String(Math.floor(totalMinutes / 60)).padStart(2, '0') + ':'
    + String(totalMinutes % 60).padStart(2, '0');
}

/**
 * Centralized approximate moonrise/moonset data for a date and phase.
 *
 * The phase model is location-independent and therefore intentionally marked
 * approximate. Location-aware providers can replace this DTO without forcing
 * consumers to know the provider response shape.
 * @param {number} frac lunar fractional age (0..1)
 * @param {object} [options]
 * @returns {{moonrise:string, moonset:string, approximate:boolean}}
 */
function lunarRiseSet(frac, options) {
  options = options || {};
  var riseHour = (6 + (frac * 24)) % 24;
  var setHour = (riseHour + 12) % 24;
  // User request: when a base location is set, show rise/set in the BASE
  // location's approximate timezone instead of the device's. The phase model
  // is location-independent; the heuristic hours are the observer's local
  // wall clock, so we shift them by the difference between the base
  // meridian (rounded to a whole hour) and the device's timezone meridian.
  // Best-effort — real location-based rise/set (astro events cache) replaces
  // this DTO where available.
  if (typeof options.longitude === 'number' && !isNaN(options.longitude)) {
    var deviceLon = -(new Date().getTimezoneOffset() / 4);
    var baseLon = Math.round(options.longitude / 15) * 15;
    var deltaH = (baseLon - deviceLon) / 15;
    riseHour += deltaH;
    setHour += deltaH;
  }
  return {
    moonrise: _formatLunarTime(riseHour),
    moonset: _formatLunarTime(setHour),
    approximate: options.approximate !== false
  };
}

/** Return the shared moonrise/moonset DTO for an epoch in milliseconds. */
function lunarRiseSetForDate(ms, options) {
  return lunarRiseSet(lunarFrac(ms), options);
}

/**
 * Peak viewing / transit time (when the moon is highest in the sky)
 * based on fractional age. Returns a string in "HH:MM" format.
 * New moon transits at ~12:00 (noon), full moon at ~00:00 (midnight).
 */
function lunarTransitTime(frac) {
  var transitHour = (12 + (frac * 24)) % 24;
  var hh = Math.floor(transitHour);
  var mm = Math.round((transitHour - hh) * 60);
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

// ── Exports ──────────────────────────────────────────────────────────

var LunarUtils = {
  lunarFrac: lunarFrac,
  lunarIllum: lunarIllum,
  lunarPhaseName: lunarPhaseName,
  lunarGlyph: lunarGlyph,
  lunarCellClass: lunarCellClass,
  lunarCellBg: lunarCellBg,
  lunarDateLabel: lunarDateLabel,
  lunarNextNewMoons: lunarNextNewMoons,
  lunarNextFullMoon: lunarNextFullMoon,
  lunarWindowLabel: lunarWindowLabel,
  stargazingQuality: stargazingQuality,
  stargazingLabel: stargazingLabel,
  lunarHint: lunarHint,
  lunarRiseSet: lunarRiseSet,
  lunarRiseSetForDate: lunarRiseSetForDate,
  lunarTransitTime: lunarTransitTime,
  LUNAR_MONTHS: LUNAR_MONTHS,
  STARGAZING_THRESHOLDS: STARGAZING_THRESHOLDS,
  LUNAR_REF_NEW_MOON: LUNAR_REF_NEW_MOON,
  LUNAR_SYNODIC_MS: LUNAR_SYNODIC_MS
};

// ES module export
export { LunarUtils };
export {
  lunarFrac, lunarIllum, lunarPhaseName, lunarGlyph,
  lunarCellClass, lunarCellBg, lunarDateLabel,
  lunarNextNewMoons, lunarNextFullMoon, lunarWindowLabel,
  stargazingQuality, stargazingLabel, lunarHint, lunarRiseSet,
  lunarRiseSetForDate
};

// Window global for GAS consumers (e.g. LunarForecastPanel.mjs)
if (typeof window !== 'undefined') {
  window.LunarUtils = LunarUtils;
}
