/**
 * TYPOGRAPHY: Centralized font sizing and weighting rules.
 * Provides a single source of truth for consistent text styles across the application.
 *
 * ── Phase 1C/1D: ESM migration ─────────────────────────────────────
 * Migrated from classic-script to ESM so it can be loaded via
 * `await import('./Typography.mjs')` in server.js (replacing the
 * legacy `vm.runInContext()` call). No GAS-only globals are referenced.
 */
export const TYPOGRAPHY = {
  FONT_FAMILIES: {
    PRIMARY: 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif',
    MONOSPACE: 'monospace'
  },
  FONT_SIZES: {
    XXS: '8px',
    XS: '10px',
    SM: '12px',
    MD: '14px',
    LG: '16px',
    XL: '18px',
    XXL: '22px',
    XXXL: '28px'
  },
  FONT_WEIGHTS: {
    LIGHT: 300,
    NORMAL: 400,
    MEDIUM: 500,
    BOLD: 700,
    BLACK: 900
  },
  LINE_HEIGHTS: {
    COMPACT: 1.2,
    NORMAL: 1.5,
    RELAXED: 1.8
  }
};
