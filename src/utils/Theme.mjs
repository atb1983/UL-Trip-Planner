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

const PALETTE = {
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
  };

const SEMANTIC = {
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
  };

const ALPHA = {
    BORDER_SOFT: 0.06,         // subtle border (telemetry HUD top-divider)
    BORDER_MEDIUM: 0.1,        // medium border (user-info container)
    TEXT_MUTED: 0.5,           // subdued text (telemetry labels)
    TEXT_SOFT: 0.6,            // soft text (breadcrumb)
    BRAND_HOVER_BG: 0.1,       // brand-tinted hover background
    BRAND_HOVER_BORDER: 0.3,   // brand-tinted hover border
    BRAND_TEXT_GLOW: 0.3       // brand-tinted text-shadow glow
  };

const GEAR_CATEGORIES = {
    'strategy':    { color: '#f1c40f', alpha: 0.05, label: '💡 Planning' },
    'logistics':   { color: '#e67e22', alpha: 0.05, label: '⚙️ Details' },
    'environment': { color: '#1abc9c', alpha: 0.1,  label: '🌍 Environment' },
    'thermal':     { color: '#5dade2', alpha: 0.05, label: '🌡️ Comfort' },
    'navigation':  { color: '#a29bfe', alpha: 0.05, label: '🧭 Navigation' },
    'safety':      { color: '#e74c3c', alpha: 0.05, label: '🩹 Care' },
    'medical':     { color: '#ff7675', alpha: 0.05, label: '⚕️ Health' },
    'intel':       { color: '#34495e', alpha: 0.05, label: '🧠 Insights' },
    'nutrition':   { color: '#2ecc71', alpha: 0.05, label: '🍎 Nutrition' },
    'sleep':       { color: '#8b5cf6', alpha: 0.05, label: '🛌 Sleep' },
    'base':        { color: '#3498db', alpha: 0.05, label: '⚙️ Essentials' },
    'other':       { color: '#9b59b6', alpha: 0.05, label: '📦 Other' }
  };

// ── Unified Gear Taxonomy (canonical) ─────────────────────────────────────
//
// Single source of truth for gear packing categories, icons, tints, and
// subcategories. Replaces the legacy per-file CAT_ICONS maps.
const UNIFIED_GEAR_TAXONOMY = {
  clothing: {
    icon: '🧥',
    color: '#38bdf8',
    label: 'Clothing',
    subcategories: {
      active:     { icon: '🏃', color: '#38bdf8', label: 'Active Layer' },
      // 'Static' is the renamed Clothing subcategory ('Camp Layer' before) —
      // the key stays 'camp' so persisted theme/color lookups keep resolving.
      camp:       { icon: '⛺', color: '#7dd3fc', label: 'Static' },
      shell:      { icon: '🛡️', color: '#93c5fd', label: 'Shell' },
      bottoms:    { icon: '👖', color: '#bae6fd', label: 'Bottoms' },
      socks:      { icon: '🧦', color: '#e0f2fe', label: 'Socks' },
      shoes:      { icon: '👟', color: '#f0f9ff', label: 'Shoes' },
      gloves:     { icon: '🧤', color: '#0284c7', label: 'Gloves' },
      head:       { icon: '🎩', color: '#38bdf8', label: 'Head' },
      neck:       { icon: '🧣', color: '#0ea5e9', label: 'Neck' },
      accessories:{ icon: '🧣', color: '#0ea5e9', label: 'Accessories' },
      // The catch-all filing bucket (see GearTaxonomy): a Clothing row no
      // body-part sub names, e.g. underwear.
      others:     { icon: '📦', color: '#38bdf8', label: 'Others' }
    }
  },
  companion: {
    icon: '🐕',
    color: '#f97316',
    label: 'Companion',
    subcategories: {
      dogGear:  { icon: '🐕', color: '#f97316', label: 'Dog Gear' },
      dogSleep: { icon: '🛌', color: '#fb923c', label: 'Dog Sleep' }
    }
  },
  sleep: {
    icon: '🛌',
    color: '#a78bfa',
    label: 'Sleep',
    subcategories: {
      pad:     { icon: '🛏️', color: '#a78bfa', label: 'Pad' },
      tent:    { icon: '⛺', color: '#c4b5fd', label: 'Tent' },
      bag:     { icon: '🛌', color: '#ddd6fe', label: 'Bag' },
      top:     { icon: '👕', color: '#e9d5ff', label: 'Top' },
      bottoms: { icon: '👖', color: '#ede9fe', label: 'Bottoms' },
      accessories: { icon: '🧣', color: '#f5f3ff', label: 'Accessories' }
    }
  },
  nutrition: {
    icon: '🍳',
    color: '#10b981',
    label: 'Nutrition',
    subcategories: {
      stove:     { icon: '🔥', color: '#10b981', label: 'Stove' },
      cookware:  { icon: '🍳', color: '#34d399', label: 'Cookware' },
      filter:    { icon: '💧', color: '#6ee7b7', label: 'Filter / Treatment' },
      bottle:    { icon: '🥤', color: '#a7f3d0', label: 'Bottle / Reservoir' },
      food:      { icon: '🍎', color: '#d1fae5', label: 'Food' }
    }
  },
  essentials: {
    icon: '🧭',
    color: '#f59e0b',
    label: 'Essentials',
    subcategories: {
      pack:          { icon: '🎒', color: '#f59e0b', label: 'Pack' },
      navigation:    { icon: '🧭', color: '#f59e0b', label: 'Navigation' },
      firstAid:      { icon: '🩹', color: '#fbbf24', label: 'First Aid' },
      headlamp:      { icon: '🔦', color: '#fcd34d', label: 'Headlamp' },
      repair:        { icon: '🔧', color: '#fde68a', label: 'Repair' },
      sunProtection: { icon: '🧴', color: '#fef3c7', label: 'Sun Protection' }
    }
  }
};

const ATMOSPHERE = {
    NIGHT: '#0b1021',
    SUNRISE: '#ffd700',
    DAY: '#4faafb',
    SUNSET: '#ff4500'
  };

const VISUALIZATION = {
    TEMP: { HOT: '#ff7675', MILD: '#f1c40f', COLD: '#3498db' },
    RAIN: { LOW: '#3498db', MOD: '#2ecc71', HIGH: '#f1c40f' },
    WIND: { HIGH: '#e74c3c', MOD: '#f1c40f', LOW: '#3498db' }
  };

export const THEME = {
  PALETTE,
  SEMANTIC,
  ALPHA,
  GEAR_CATEGORIES,
  UNIFIED_GEAR_TAXONOMY,
  ATMOSPHERE,
  VISUALIZATION,

// 6. DARK mode overrides (P0.3 PR-N) — per-token override values
  // applied inside @media (prefers-color-scheme: dark). Initially
  // shallow clones of the base PALETTE/SEMANTIC/ALPHA — structurally
  // present, no-op behaviorally. Establishes the mechanism so future
  // PRs can vary per-token, e.g.:
  //   DARK: { PALETTE: { ...PALETTE, BLACK_GLASS: 'rgba(0,0,0,0.4)' } }
  // to deepen black-glass for users who prefer dark. The emitter
  // (scripts/build-theme-css.mjs) re-emits THEME.DARK.PALETTE,
  // THEME.DARK.SEMANTIC, THEME.DARK.ALPHA inside the @media block.
  // GEAR_CATEGORIES, ATMOSPHERE, and VISUALIZATION are NOT re-emitted
  // per P0.3 scope — extending to other sections is a follow-up if/when
  // a token there needs to differ between light and dark.
  DARK: {
    PALETTE: { ...PALETTE },
    SEMANTIC: { ...SEMANTIC },
    ALPHA: { ...ALPHA }
  }
};

export { UNIFIED_GEAR_TAXONOMY };

