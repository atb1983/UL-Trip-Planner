/**
 * postcss.config.mjs — PostCSS pipeline for Trip Dialed.
 *
 * Provides:
 *   - autoprefixer: adds vendor prefixes for broad browser support
 *
 * CSS minification is handled by Vite's built-in Lightning CSS
 * (enabled via `build.minify` in vite.config.mjs) rather than cssnano,
 * avoiding a redundant minification step.
 *
 * Inline `<style>` blocks inside HTML files are not processed by
 * this pipeline — they are emitted as asset strings by Vite's custom
 * HTML plugin. To apply PostCSS to inline styles, a custom Vite plugin
 * would be needed (deferred).
 *
 * ── Setup ──────────────────────────────────────────────────────────
 *   npm install -D postcss autoprefixer
 * ────────────────────────────────────────────────────────────────────
 */

export default {
  plugins: {
    // Browser targets read from .browserslistrc at project root.
    // Shared by autoprefixer + ESLint + any future tooling.
    autoprefixer: {}
  }
};
