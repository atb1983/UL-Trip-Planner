/**
 * build-theme-css.mjs — P0.1 design-token emitter
 * ================================================
 *
 * Reads the canonical semantic tokens from `src/utils/Theme.mjs`
 * and emits them as CSS custom properties at `proposal/styles/theme.css`.
 *
 * Why emit CSS variables from a JS object?
 * ----------------------------------------
 * The mockups (proposal/*_mockup.html) and the production stylesheets
 * (Styles*.html) both hard-code rgba()/hex values. When we want to
 * dark-mode, change brand colors, or run visual regression tests
 * against a single source-of-truth, the hard-codes have to be
 * replaced with `var(--semantic-text-main)` etc. — and those `var()`
 * references need a file that declares the variables.
 *
 * Right now `src/utils/Theme.mjs` is consumed by JS at runtime (the
 * gear overlay renderer etc. read `THEME.GEAR_CATEGORIES`), but no
 * CSS variable layer exposes the same tokens to stylesheets. This
 * script bridges the two worlds: it reads the JS object once, emits
 * a flat `:root { … }` block with `--palette-*` / `--semantic-*` /
 * `--gear-*-color` / `--gear-*-alpha` / `--atmosphere-*` /
 * `--viz-*-*` custom properties, and writes the result to
 * `proposal/styles/theme.css`.
 *
 * The build pipeline then copies this file to `public/styles/theme.css`
 * (vite.config.mjs#staticFilesPlugin) and injects a
 * `<link rel="stylesheet" href="styles/theme.css">` tag into every
 * HTML entry's <head> (vite.config.mjs#htmlEmitPlugin). After build,
 * stylesheets can do `color: var(--semantic-text-main)` and the
 * resolution chain is: theme.css → :root → Styles.html selectors.
 *
 * Why proposal/styles/ and not src/styles/ or public/styles/?
 * -----------------------------------------------------------
 * Per AGENTS.md: `public/` is a build-output directory — never edit
 * manually. `src/` holds domain logic but not generated artifacts
 * (Theme.mjs is the source-of-truth, theme.css is a *derived* artifact
 * that anyone can regenerate). The `proposal/` directory is the
 * "design workspace" — it hosts the mockups + design language. Putting
 * `proposal/styles/theme.css` there makes it discoverable alongside
 * the mockups that consume those tokens, while keeping it clearly
 * marked as auto-generated (see the file header comment).
 *
 * If/when a future PR moves the design tokens into a more permanent
 * home (e.g. as a build artifact in `public/styles/`), this script
 * only needs the OUTPUT_PATH to change.
 *
 * Token-naming convention
 * -----------------------
 * JS key: `TEXT_MAIN`         → CSS var: `--semantic-text-main`
 * JS key: `GRAY_LIGHT`        → CSS var: `--palette-gray-light`
 * JS key: `GEAR.strategy`     → CSS vars: `--gear-strategy-color`, `--gear-strategy-alpha`
 * JS key: `ATMOSPHERE.NIGHT`  → CSS var: `--atmosphere-night`
 * JS key: `VIZ.TEMP.HOT`      → CSS var: `--viz-temp-hot`
 *
 * GEAR_CATEGORIES entries are split into `-color` + `-alpha` rather
 * than emitting one composite `rgba()` var. Future dark-mode PRs
 * can rotate color via `color: rgb(var(--gear-X-color-rgb) / var(--gear-X-alpha))`
 * (with a complementary `--gear-X-color-rgb: r, g, b` triplet) but
 * for P0.1 we keep the hex-string shape to match what JS already
 * consumes verbatim.
 *
 * Reduced-motion baseline
 * -----------------------
 * The `prefers-reduced-motion` block at the bottom of the file is
 * boilerplate a11y hygiene — the mockups reference these tokens but
 * also define transitions inline; the safety net at the root catches
 * anything the inline transitions miss. Mirrors the §6 "Reduced Motion
 * Respect" item in AGENTS.md's Unified Production Page Standard
 * Checklist.
 *
 * Usage
 * -----
 *   node scripts/build-theme-css.mjs           # one-shot emit
 *   npm run build:theme                        # same, via npm script
 *   npm run prebuild                           # runs as part of prebuild chain
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const THEME_PATH = path.resolve(__dirname, '../src/utils/Theme.mjs');
const OUTPUT_PATH = path.resolve(__dirname, '../proposal/styles/theme.css');

// ──────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────

/**
 * snake_case → kebab-case (PALETTE.GRAY_LIGHT → gray-light).
 * The Theme.mjs keys are SCREAMING_SNAKE for PALETTE/SEMANTIC
 * (.TEXT_MAIN) and snake_case for GEAR_CATEGORIES names
 * ('logistics'), ATMOSPHERE keys (.NIGHT), and VISUALIZATION
 * nested levels (.HOT/.LOW). Normalize all to lowercase + dashes.
 *
 * @param {string} name
 * @returns {string}
 */
function toKebab(name) {
  return String(name).toLowerCase().replace(/_/g, '-');
}

// ──────────────────────────────────────────────────────────────────
// Emit
// ──────────────────────────────────────────────────────────────────

/**
 * Build the full CSS string from the THEME object. Pure function
 * (no I/O) so it can be unit-tested in tests.js by importing the
 * helper directly.
 *
 * @param {Object} THEME — the exported object from src/utils/Theme.mjs
 * @returns {{css: string, tokenCount: number}}
 */
export function buildThemeCss(THEME) {
  let css = '';
  let tokenCount = 0;

  // ────────────────────────────────────────────────────────────────
  // File header (helps humans spot auto-generated files)
  // ────────────────────────────────────────────────────────────────
  css += '/*\n';
  css += ' * theme.css — AUTO-GENERATED. DO NOT EDIT.\n';
  css += ' * Source of truth: src/utils/Theme.mjs\n';
  css += ' * Generator: scripts/build-theme-css.mjs\n';
  css += ` * Generated: ${new Date().toISOString()}\n`;
  css += ' *\n';
  css += ' * To change a token: edit src/utils/Theme.mjs, then run\n';
  css += ' *   npm run build:theme\n';
  css += ' * (or `npm run prebuild` which invokes the same script).\n';
  css += ' */\n\n';

  // ────────────────────────────────────────────────────────────────
  // :root — design tokens
  // ────────────────────────────────────────────────────────────────
  css += ':root {\n';

  // 1. PALETTE — base color map (brand, grays, atmospheric tones)
  // JS: `WHITE` → CSS: `--palette-white`. Hex/rgba strings pass
  // through verbatim so CSS interprets them identically to the
  // JS-side usage (e.g. `background: var(--palette-black-glass)`).
  css += '\n  /* PALETTE — base color map (brand + ingredient colors) */\n';
  for (const [key, value] of Object.entries(THEME.PALETTE)) {
    css += `  --palette-${toKebab(key)}: ${value};\n`;
    tokenCount++;
  }

  // 2. SEMANTIC — functional mappings (text/borders/status/nav)
  // rgba() values pass through verbatim. The composability
  // trade-off (splitting into base-rgb + alpha) is a future
  // concern tracked in proposal/implementation_roadmap.md P5.
  css += '\n  /* SEMANTIC — functional color mapping (text/borders/status/nav) */\n';
  for (const [key, value] of Object.entries(THEME.SEMANTIC)) {
    css += `  --semantic-${toKebab(key)}: ${value};\n`;
    tokenCount++;
  }

  // 2a. ALPHA — composable translucency tiers (P0.2 PR-N). Each value
  // is a bare float (no unit) so callers compose via
  // `rgba(R, G, B, var(--alpha-X))`. The values are stored as
  // Numbers, not strings, because the consumer expects a numeric
  // argument inside rgba() — strings would either silently fail or
  // require stripping quotes at every call site. Keeps the
  // semantic-name → translucent-tier intent grep-able.
  css += '\n  /* ALPHA — composable translucency tiers (text-muted, border-soft, brand-glow, …) */\n';
  for (const [key, value] of Object.entries(THEME.ALPHA)) {
    css += `  --alpha-${toKebab(key)}: ${value};\n`;
    tokenCount++;
  }

  // 3. GEAR_CATEGORIES — split color + alpha. Composite rgba()
  //    is built downstream (e.g. `background: var(--gear-strategy-color)`,
  //    or `color-mix(... in the variable alpha)`). P0.1 keeps the
  //    shape 1:1 with THEME.GEAR_CATEGORIES so JS-side renderers
  //    reading `THEME.GEAR_CATEGORIES[name].color` continue to
  //    work unchanged.
  css += '\n  /* GEAR_CATEGORIES — equipment-specific colors (color + alpha per category) */\n';
  for (const [name, def] of Object.entries(THEME.GEAR_CATEGORIES)) {
    const k = toKebab(name);
    css += `  --gear-${k}-color: ${def.color};\n`;
    css += `  --gear-${k}-alpha: ${def.alpha};\n`;
    css += `  --gear-${k}-label: "${def.label}";\n`;
    tokenCount += 3;
  }

  // 4. ATMOSPHERE — time-of-day / sky tokens.
  css += '\n  /* ATMOSPHERE — time-of-day + sky tokens */\n';
  for (const [key, value] of Object.entries(THEME.ATMOSPHERE)) {
    css += `  --atmosphere-${toKebab(key)}: ${value};\n`;
    tokenCount++;
  }

  // 5. VISUALIZATION — SVG graph tokens (3 levels per metric).
  css += '\n  /* VISUALIZATION — SVG graph tokens (temp/rain/wind levels) */\n';
  for (const [category, levels] of Object.entries(THEME.VISUALIZATION)) {
    const catK = toKebab(category);
    for (const [level, value] of Object.entries(levels)) {
      css += `  --viz-${catK}-${toKebab(level)}: ${value};\n`;
      tokenCount++;
    }
  }

  css += '}\n\n';

  // ----------------------------------------------------------------
  // prefers-color-scheme: dark — override baseline tokens for dark UA
  // ----------------------------------------------------------------
  // The app's :root tokens are dark-flavored by default. This block
  // re-emits THEME.DARK.PALETTE / SEMANTIC / ALPHA inside a UA
  // dark-preference media query so future PRs can vary specific
  // tokens per user preference without restructuring the emitter.
  // For P0.3 the dark block is a structural no-op (shallow clones of
  // the baseline); a follow-up PR will mutate THEME.DARK.* entries
  // to provide light-mode-aware overrides. GEAR_CATEGORIES /
  // ATMOSPHERE / VISUALIZATION are not re-emitted here because
  // their values are mode-agnostic (gear category labels don't
  // shift between light/dark; atmospheric sky colors vary per
  // time-of-day, not per UA preference).
  css += '@media (prefers-color-scheme: dark) {\n';
  css += '  :root {\n';

  // PALETTE — dark variants
  css += '\n    /* PALETTE — dark UA preference */\n';
  for (const [key, value] of Object.entries(THEME.DARK.PALETTE)) {
    css += `    --palette-${toKebab(key)}: ${value};\n`;
  }

  // SEMANTIC — dark variants
  css += '\n    /* SEMANTIC — dark UA preference */\n';
  for (const [key, value] of Object.entries(THEME.DARK.SEMANTIC)) {
    css += `    --semantic-${toKebab(key)}: ${value};\n`;
  }

  // ALPHA — dark variants (composition-friendly; raise/lower tiers globally)
  css += '\n    /* ALPHA — dark UA preference */\n';
  for (const [key, value] of Object.entries(THEME.DARK.ALPHA)) {
    css += `    --alpha-${toKebab(key)}: ${value};\n`;
  }

  css += '  }\n';
  css += '}\n\n';

  // ────────────────────────────────────────────────────────────────
  // prefers-reduced-motion baseline
  // ────────────────────────────────────────────────────────────────
  // Mirrors AGENTS.md §6 "Reduced Motion Respect" Unified Production
  // Page Standard item. Components that want to ANIMATE can opt in
  // with `:root { --motion-duration: 0.3s }` and use
  // `transition: var(--motion-duration)` — for P0.1 we ship the
  // blanket kill-switch so existing animations don't trip a11y audits.
  css += '@media (prefers-reduced-motion: reduce) {\n';
  css += '  *,\n';
  css += '  *::before,\n';
  css += '  *::after {\n';
  css += '    animation-duration: 0.001ms !important;\n';
  css += '    animation-iteration-count: 1 !important;\n';
  css += '    transition-duration: 0.001ms !important;\n';
  css += '    scroll-behavior: auto !important;\n';
  css += '  }\n';
  css += '}\n';

  return { css, tokenCount };
}

// ──────────────────────────────────────────────────────────────────
// Main (CLI)
// ──────────────────────────────────────────────────────────────────

async function main() {
  // Dynamic import keeps the ESM consumption pattern (consistent
  // with vite.config.mjs's `require()` of Theme.mjs's sibling
  // modules). Works because Theme.mjs has no side-effectful globals
  // (per the file's own header comment — it's pure ESM).
  //
  // pathToFileURL: the ESM loader accepts a bare path specifier only when it
  // is a real URL. A `path.resolve()` result is `C:\...` on Windows, which the
  // loader rejects ("Only URLs with a scheme in: file, data, and node are
  // supported") — so `npm run build` and the idempotency tests died before the
  // theme was emitted on that platform. Same normalization the CLI guard below
  // already uses for argv.
  const mod = await import(pathToFileURL(THEME_PATH).href);
  const THEME = mod.THEME;

  if (!THEME) {
    throw new Error(`src/utils/Theme.mjs did not export THEME — got keys: ${Object.keys(mod).join(', ')}`);
  }

  const { css, tokenCount } = buildThemeCss(THEME);

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, css, 'utf8');

  console.log(`✓ theme.css emitted (${tokenCount} tokens, ${css.length} bytes)`);
  console.log(`  → ${path.relative(process.cwd(), OUTPUT_PATH)}`);
}

// CLI guard: only run `main()` when invoked as the entry script.
// Standard Node ESM pattern (pathToFileURL normalizes the argv path
// to a `file://` URL regardless of how it was passed — relative,
// absolute, or backslashed on Windows). Avoids the brittle
// `endsWith(process.argv[1])` heuristic the first draft used.
// When `tests.js` runs the build via `execSync`, this script is the
// entry, so `main()` fires. The `process.argv[1]` null-check guards
// against `pathToFileURL(undefined)` throwing if the module is
// required (not run) directly.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('❌ build-theme-css.mjs failed:', err.message);
    process.exit(1);
  });
}
