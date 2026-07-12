/**
 * THEME: Centralized design tokens and semantic color definitions.
 * Provides a single source of truth for the application's visual identity.
 * Following best practices for semantic naming and avoiding military terminology.
 *
 * ── Phase 1C/1D: ESM migration ─────────────────────────────────────
 * Migrated from classic-script to ESM so it can be loaded via
 * `await import('./Theme.mjs')` in server.js (replacing the legacy
 * `vm.runInContext()` call). No GAS-only globals are referenced, so
 * the globalThis shim from `server/gas-shim.js` is not needed for
 * this file. The .mjs extension is kept for now so the file can
 * coexist with the remaining classic-script root files; once all
 * root files are ESM, the suffix can be dropped.
 */
export const THEME = {
  // 1. Base Color Palette (Brand & Ingredient Colors)
  PALETTE: {
    WHITE: '#ffffff',
    OFF_WHITE: '#f0f4f8',
    GRAY_LIGHT: '#cbd5e0',
    GRAY_SOFT: '#bdc3c7',
    GRAY_DIM: '#777',
    BLACK_DEEP: '#050505',
    BLACK_NIGHT: '#0b1021',
    BLACK_GLASS: 'rgba(0,0,0,0.25)',
    GOLD: '#f1c40f',
    ORANGE: '#e67e22',
    RED: '#e74c3c',
    PINK: '#ff7675',
    TEAL: '#1abc9c',
    BLUE_LIGHT: '#5dade2',
    BLUE_MAIN: '#3498db',
    BLUE_SKY: '#4faafb',
    BLUE_DEEP: '#1c4595',
    VIOLET: '#8b5cf6',
    PURPLE_SOFT: '#a29bfe',
    PURPLE_MAIN: '#9b59b6',
    GREEN: '#2ecc71',
    NAVY: '#34495e',
    SUNSET: '#ff4500',
    SUNRISE: '#ffd700'
  },

  // 2. Semantic Theming (Functional color mapping)
  SEMANTIC: {
    // Text and Borders
    TEXT_MAIN: '#ffffff',
    TEXT_DIM: 'rgba(255,255,255,0.4)',
    TEXT_MUTE: '#777',
    TEXT_SOFT: '#bdc3c7',
    BORDER_LIGHT: 'rgba(255,255,255,0.05)',
    BG_GLASS: 'rgba(0,0,0,0.25)',

    // Status and Feedback
    SUCCESS: '#2ecc71',
    CAUTION: '#f1c40f',
    WARNING: '#e67e22',
    CRITICAL: '#ff7675',
    STABLE: '#2ecc71',
    INFO: '#3498db',

    // Navigation & Highlights
    CELESTIAL: '#a29bfe',
    HIGHLIGHT: '#f1c40f',
    ADVENTURE_READY: '#2ecc71'
  },

  // 3. Adventure Gear Categories (Equipment specific mapping)
  GEAR_CATEGORIES: {
    'strategy':    { color: '#f1c40f', alpha: 0.05, label: '💡 Planning' },
    'logistics':   { color: '#e67e22', alpha: 0.05, label: '⚙️ Details' },
    'environment': { color: '#1abc9c', alpha: 0.1,  label: '🌍 Environment' },
    'thermal':     { color: '#5dade2', alpha: 0.05, label: '🌡️ Comfort' },
    'navigation':  { color: '#a29bfe', alpha: 0.05, label: '🧭 Navigation' },
    'safety':      { color: '#e74c3c', alpha: 0.05, label: '🩹 Care' },
    'medical':     { color: '#ff7675', alpha: 0.05, label: '⚕️ Health' },
    'intel':       { color: '#34495e', alpha: 0.05, label: '🧠 Insights' },
    'nutrition':   { color: '#2ecc71', alpha: 0.05, label: '🍎 Nutrition' },
    'sleep':       { color: '#8b5cf6', alpha: 0.05, label: '🛌 Sleep System' },
    'base':        { color: '#3498db', alpha: 0.05, label: '⚙️ Essentials' },
    'other':       { color: '#9b59b6', alpha: 0.05, label: '📦 Other' }
  },

  // 4. Atmosphere & Environment (Time and sky coloring)
  ATMOSPHERE: {
    NIGHT: '#0b1021',
    SUNRISE: '#ffd700',
    DAY: '#4faafb',
    SUNSET: '#ff4500'
  },

  // 5. Data Visualization (SVG graph tokens)
  VISUALIZATION: {
    TEMP: { HOT: '#ff7675', MILD: '#f1c40f', COLD: '#3498db' },
    RAIN: { LOW: '#3498db', MOD: '#2ecc71', HIGH: '#f1c40f' },
    WIND: { HIGH: '#e74c3c', MOD: '#f1c40f', LOW: '#3498db' }
  }
};
