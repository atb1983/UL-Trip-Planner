#!/usr/bin/env node
/**
 * scripts/rebuild-styles.mjs
 *
 * Rebuilds src/styles/Styles.html from the partial CSS files in
 * src/styles/styles/. Uses separate <style> blocks (one per partial)
 * instead of CSS @import, avoiding extra HTTP requests and keeping
 * the build pipeline unchanged.
 *
 * The partial CSS files in src/styles/styles/ are the CANONICAL SOURCE.
 * Edit those, then run:
 *   node scripts/rebuild-styles.mjs    # rebuild Styles.html
 *
 * Or run both scripts to do a full split + rebuild cycle:
 *   node scripts/split-styles.mjs --apply
 *   node scripts/rebuild-styles.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const STYLES_FILE = path.join(ROOT, 'src', 'styles', 'Styles.html');
const STYLES_DIR = path.join(ROOT, 'src', 'styles', 'styles');

// Canonical order of partial files (matching the original CSS cascade order)
// Order matches original Styles.html cascade: universal reset first,
// then @font-face, tokens, base body rules, components, then overrides.
const IMPORT_ORDER = [
  '_preamble.css',     // universal reset * { box-sizing: border-box }
  '_fonts.css',        // @font-face declarations (Inter + Sora)
  '_tokens.css',       // :root CSS custom properties
  '_base.css',         // body / typography base rules
  '_tooltips.css',     // .custom-tooltip, .score-tooltip, .floating-tooltip
  '_cards.css',        // advice cards, briefing, badges, status
  '_flow-card.css',    // canonical generic 3D flow card & carousel track
  '_buttons.css',      // .header-btn, .segmented-control, .tab-btn, .filter-btn
  '_forms.css',        // input, select, button base styles
  '_gear.css',         // gear rows, strike-label, weight breakdown
  '_settings.css',     // embedded settings, category nav
  '_toast.css',        // .toast-notification system
  '_skeleton.css',     // .skeleton-block loaders  '_utilities.css',     // utility classes to replace inline styles
  '_animations.css',     // @keyframes (pulse, shimmer, confetti, etc.)
  '_weather.css',      // .daylight-bar, .weather-summary
  '_stepper.css',      // .mission-stepper progress
  '_hero-ring.css',    // canonical HeroRing (hr-ring/hr-svg/hr-fill/hr-num)
  '_mission-card.css',  // .active-mission-bg, .mission-card-* variants
  '_dashboard-widgets.css', // trip history, dashboard hero, widgets
  '_widgets.css',          // .widget card chrome, w-h, w-title, w-meta, accent bar, collapse preview
  // Emergency SOS dialog body — global so the dashboard/AT hero chip's
  // fallback (no ActiveTripFullWidget mount) is styled too.
  '_active-trip-sos.css',

  '_gear-reskin.css',    // gear optimizer + gear closet glassmorphic reskin
  '_overrides.css',    // per-modal overrides, z-index, legacy fixes
  '_panel-primitives.css',  // shared panel .panel-btn, .panel-card, .panel-field, etc.
  '_hydration-blocks.css',  // the resupply plan + Adventure Crew blocks (widget AND panel)
  '_shared-ui.css',    // .ul-ico, .at-badge, .up-section primitives
  '_command-palette.css',   // shell command palette overlay (PR-TF.25)
  '_mobile-shell.css',  // PR-A13: safe-area insets, 44px touch targets, bottom-nav
  '_field-mode.css',    // FM-2: phone companion surface (#shell.shell-mode-field)
];


function main() {
  if (!fs.existsSync(STYLES_DIR)) {
    console.error(`[rebuild-styles] ERROR: ${STYLES_DIR} not found. Run split-styles.mjs first.`);
    process.exit(1);
  }

  // Read all partial files
  const styles = [];
  let missing = false;
  for (const filename of IMPORT_ORDER) {
    const filePath = path.join(STYLES_DIR, filename);
    if (!fs.existsSync(filePath)) {
      console.warn(`[rebuild-styles] WARNING: ${filename} not found — skipping`);
      missing = true;
      continue;
    }
    const content = fs.readFileSync(filePath, 'utf8').trim();
    if (content) {
      styles.push({ filename, content });
    }
  }

  if (styles.length === 0) {
    console.error('[rebuild-styles] ERROR: No partial CSS files found to rebuild from.');
    process.exit(1);
  }

  if (missing) {
    console.warn('[rebuild-styles] Some partials were missing — will proceed with available files.');
  }

  // Generate Styles.html with multiple <style> blocks
  const header = `<!--
  ════════════════════════════════════════════════════════════════
  Styles.html — GENERATED FILE. DO NOT EDIT DIRECTLY.
  ════════════════════════════════════════════════════════════════

  Canonical source files are in src/styles/styles/.
  To edit styles:
    1. Edit the appropriate file in src/styles/styles/
    2. Run: node scripts/rebuild-styles.mjs
    3. Verify: npm run build

  Generated: ${new Date().toISOString()}
  ──────────────────────────────────────────────────────────────
-->
`;

  let output = header;

  for (const { filename, content } of styles) {
    const name = filename.replace(/^_/, '').replace(/\.css$/, '');
    output += `<!-- ── ${name} ──────────────────────────────────── -->\n`;
    output += `<style>\n${content}\n</style>\n\n`;
  }

  output = output.replace(/\n{3,}/g, '\n\n').trim() + '\n';

  fs.writeFileSync(STYLES_FILE, output, 'utf8');
  console.log(`[rebuild-styles] ✅ Rebuilt ${STYLES_FILE}`);
  console.log(`  → ${styles.length} partials inlined into ${STYLES_FILE}`);
  console.log(`  → Total size: ${output.length.toLocaleString()} bytes`);

  // Verify the total line count
  const lineCount = output.split('\n').length;
  console.log(`  → Total lines: ${lineCount}`);
}

main();
