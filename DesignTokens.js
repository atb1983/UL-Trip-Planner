// DesignTokens.js
// Centralized design token definitions for Pack Dialed: Trip Planner
// Provides color palette, spacing, border radius, and shadow tokens.
// This file is imported by Styles.html via script tag.

const DESIGN_TOKENS = {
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

// Export for global access (if needed)
if (typeof window !== 'undefined') {
  window.DESIGN_TOKENS = DESIGN_TOKENS;
}
