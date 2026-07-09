/**
 * DesignTokens.mjs
 * Centralized design token definitions for Trip Dialed
 * Provides color palette, spacing, border radius, and shadow tokens.
 *
 * ── Phase 1C: ESM migration ─────────────────────────────────────────
 * This is the first file migrated from classic-script to ESM. Previously
 * it lived at the project root as `DesignTokens.js` and was loaded by
 * the Node VM's `loadScripts()` loop. The VM uses `vm.runInContext` and
 * cannot parse ESM `export` syntax without the experimental
 * `vm.SourceTextModule` API. No server-side code references DESIGN_TOKENS
 * today (verified by code search), so the file is safe to move out of
 * the VM entirely.
 *
 * The file is renamed to `.mjs` (Node's ESM-by-extension convention)
 * so the test runner can import it via `await import('./DesignTokens.mjs')`
 * from a CJS test file without needing a sub-`package.json` to set
 * `"type": "module"`. Vite handles both `.js` and `.mjs` natively; the
 * `staticFilesPlugin` in vite.config.mjs has been updated to copy both
 * extensions from `js/` to `public/js/`.
 *
 * Future migrations should follow the same pattern: convert to ESM,
 * move to `js/`, use `.mjs` extension if the file is a Node-importable
 * module that coexists with CJS tests. Once every file in `js/` is
 * ESM, we can drop the `.mjs` suffix and add a `js/package.json` with
 * `"type": "module"` to flip the whole directory to ESM at once.
 */

export const DESIGN_TOKENS = {
  // Color palette (HSL values for flexibility)
  COLORS: {
    // Primary accent
    ACCENT: 'hsl(210, 80%, 55%)', // vibrant blue
    // Backgrounds
    BG_DARK: 'hsl(210, 10%, 8%)',
    BG_LIGHT: 'hsl(210, 15%, 12%)',
    CARD: 'hsl(210, 12%, 15%)',
    // Text
    TEXT_PRIMARY: 'hsl(0, 0%, 95%)',
    TEXT_SECONDARY: 'hsl(0, 0%, 70%)',
    // Status colors
    SUCCESS: 'hsl(140, 65%, 45%)',
    WARNING: 'hsl(45, 80%, 55%)',
    CRITICAL: 'hsl(10, 80%, 55%)',
    INFO: 'hsl(210, 80%, 55%)',
    // Misc
    BORDER: 'hsl(210, 10%, 25%)',
    GLASS: 'rgba(0,0,0,0.25)'
  },
  // Sizing tokens
  SPACING: {
    XS: '4px',
    SM: '8px',
    MD: '12px',
    LG: '16px',
    XL: '24px',
    XXL: '32px'
  },
  // Border radius
  RADIUS: {
    SMALL: '6px',
    DEFAULT: '10px',
    LARGE: '14px'
  },
  // Shadow presets
  SHADOW: {
    LIGHT: '0 2px 8px rgba(0,0,0,0.2)',
    DEFAULT: '0 4px 16px rgba(0,0,0,0.3)',
    HEAVY: '0 8px 32px rgba(0,0,0,0.4)'
  }
};
