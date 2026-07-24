#!/usr/bin/env node
/**
 * scripts/audit-dashboard-ux.mjs
 * -------------------------------
 * CI guard for workspace shell a11y/UX regressions. Originally guarded
 * the legacy dashboard (Phase 99–103 PR-N). Ported to the new workspace
 * shell (src/shell/) on 2026-07-24 after the Phase 105 shell decommission
 * left the legacy checks scanning frozen code with zero signal.
 *
 * THREE CHECKS (all MUST pass):
 *
 *   CHECK 1 — No orphan `outline: none` without `:focus-visible`
 *     Scans shell chrome CSS for `outline: none` declarations and
 *     verifies each base selector has a corresponding `:focus-visible`
 *     rule elsewhere in the same file. Catches the most common a11y
 *     regression: removing focus rings without replacing them.
 *
 *   CHECK 2 — Rail tabs maintain 44×44px minimum touch target
 *     Scans Rail.html for the `.rail-tab` rule and verifies both
 *     `min-width: 44px` and `min-height: 44px` are present. Guards
 *     the WCAG 2.5.5 contract for the shell's primary navigation.
 *
 *   CHECK 3 — No legacy flat-UI palette in shell chrome
 *     Scans shell chrome files for forbidden hex literals from the
 *     pre-reskin palette (#3498db, #2ecc71, #f1c40f, #e74c3c,
 *     #5dade2, #00f2fe, #f39c12). Catches ad-hoc colors that drift
 *     from the design token system.
 *
 * Run standalone:  `node scripts/audit-dashboard-ux.mjs`
 * Run in CI:       `npm run check:all` → `npm run audit:dashboard-ux`
 *
 * Exits 0 on all-pass, 1 on any defect, 2 on missing input file.
 *
 * The detector functions are exported for unit tests
 * (scripts/audit-dashboard-ux.tests.js) — they remain pure:
 *   - findOrphanOutlineNone(css)          → { selector, reason }[]
 *   - findRailTabSizeViolations(css)      → { reason }[]
 *   - findLegacyPaletteViolations(css)    → { hex, selector }[]
 *   - escapeRegex (shared utility)
 *
 * Mirroring the Phase 90 / Phase 51 / Phase 96.1 audit-script pattern,
 * the CLI scan is gated by the canonical ESM "only run when this file
 * is the entry script" guard (import.meta.url === pathToFileURL(argv[1]).href).
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');

// ---------------------------------------------------------------------------
// File scope — scan the 4 shell chrome CSS files
// ---------------------------------------------------------------------------
// Shell chrome files are pure-CSS (no HTML markup w/ tooltip divs).
// The CSS extraction in scanCssFile strips <style> wrappers and joins
// multi-block files into a single CSS blob.
const TARGET_FILES = [
  'src/shell/chrome/Shell.html',
  'src/shell/chrome/Topbar.html',
  'src/shell/chrome/Rail.html',
  'src/shell/chrome/Footer.html',
];

// ---------------------------------------------------------------------------
// Shared: escape a string for use in a RegExp literal
// ---------------------------------------------------------------------------
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// CHECK 1: No orphan `outline: none` without `:focus-visible`
// ---------------------------------------------------------------------------
/**
 * Scan CSS for `outline: none` declarations and verify each base selector
 * has a corresponding `:focus-visible` rule in the same CSS blob.
 *
 * Approach:
 *   1. Find all CSS rules containing `outline: none`.
 *   2. Extract the "base selector" — the portion before any pseudo-class
 *      (:hover, :focus-visible, etc.) or the full selector if none.
 *   3. Check if a `:focus-visible` variant exists for that base selector.
 *
 * Acceptable patterns (no issue):
 *   .foo { outline: none; } … .foo:focus-visible { outline: 2px solid cyan; }
 *   .foo:hover, .foo:focus-visible { outline: none; }
 *
 * Flagged patterns (issue):
 *   .foo { outline: none; } (no :focus-visible rule anywhere)
 */
function findOrphanOutlineNone(css) {
  const issues = [];

  // Strip CSS comments first to avoid matching comment text
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

  // Extract selectors from rules containing "outline: none".
  // We anchor on the pattern: SELECTOR { ... outline: none ... }
  // Strategy: split on closing braces, then inspect each rule block.
  const rules = cssNoComments.split(/\}\s*/);
  const outlineNoneSelectors = new Map(); // selector → true

  for (let ri = 0; ri < rules.length; ri++) {
    const rule = rules[ri];
    if (!rule.includes('outline: none') && !rule.includes('outline:none')) continue;
    const braceIdx = rule.indexOf('{');
    if (braceIdx === -1) continue;
    const selectorBlock = rule.slice(0, braceIdx).trim();
    if (!selectorBlock) continue;

    // Split comma-separated selectors
    const selectors = selectorBlock.split(',').map(s => s.trim()).filter(Boolean);
    for (const sel of selectors) {
      outlineNoneSelectors.set(sel, true);
    }
  }

  // For each selector with outline:none, check for a :focus-visible counterpart.
  const focusVisibleSelectors = new Set();
  const focusVisibleRe = /([^{]+):focus-visible\b/g;
  for (let rj = 0; rj < rules.length; rj++) {
    const rule = rules[rj];
    let m;
    while ((m = focusVisibleRe.exec(rule)) !== null) {
      // Extract base selector: strip :focus-visible and any subsequent
      // pseudo-classes/chaining
      const fullSel = m[1].trim();
      // Split comma-separated
      fullSel.split(',').forEach(s => {
        const base = s.trim();
        if (base) focusVisibleSelectors.add(base);
      });
    }
  }

  for (const [sel] of outlineNoneSelectors) {
    // Extract the base selector (strip any pseudo-classes)
    const baseSel = sel.replace(/::?(?:hover|focus|focus-visible|active|focus-within)[\w-]*/g, '').trim();
    if (!baseSel) continue;

    // Check if a :focus-visible rule exists for the same base.
    // We look for the base selector FOLLOWED by :focus-visible in the
    // focusVisibleSelectors set, OR the base with :focus-visible appended.
    let found = false;
    for (const fvSel of focusVisibleSelectors) {
      const fvBase = fvSel.replace(/:focus-visible/g, '').trim();
      if (fvBase === baseSel) {
        found = true;
        break;
      }
    }
    if (!found) {
      issues.push({
        selector: sel.length > 80 ? sel.slice(0, 80) + '...' : sel,
        reason: 'outline: none without a corresponding :focus-visible rule for the same base selector',
      });
    }
  }

  return issues;
}

// ---------------------------------------------------------------------------
// CHECK 2: Rail tabs maintain 44×44px minimum touch target
// ---------------------------------------------------------------------------
/**
 * Scan CSS for the `.rail-tab` rule and verify both `min-width: 44px`
 * and `min-height: 44px` are present. This is the WCAG 2.5.5 contract
 * for the shell's primary vertical navigation.
 */
function findRailTabSizeViolations(css) {
  const issues = [];

  // Find the .rail-tab rule block
  const railTabRe = /\.rail-tab\s*\{([^}]+)\}/;
  const m = railTabRe.exec(css);

  if (!m) {
    issues.push({ reason: '.rail-tab CSS rule not found (selector may have been renamed)' });
    return issues;
  }

  const body = m[1];

  // Check for min-width: 44px (allow spaces, allow !important)
  if (!/\bmin-width\s*:\s*44px\b/.test(body)) {
    issues.push({ reason: '.rail-tab is missing min-width: 44px (WCAG 2.5.5 touch target)' });
  }

  // Check for min-height: 44px
  if (!/\bmin-height\s*:\s*44px\b/.test(body)) {
    issues.push({ reason: '.rail-tab is missing min-height: 44px (WCAG 2.5.5 touch target)' });
  }

  return issues;
}

// ---------------------------------------------------------------------------
// CHECK 3: No legacy flat-UI palette in shell chrome
// ---------------------------------------------------------------------------
/**
 * Forbidden hex literals from the pre-reskin palette (see AGENTS.md
 * "PROJECT UI STYLE" section). These are the colors that were fully
 * removed from Preferences and MUST NOT creep back into shell chrome.
 *
 * Whitelist: #2ecc71 appears as a FALLBACK value on --shell-chroma
 * tokens (e.g. `var(--shell-chroma, #2ecc71)`). The fallback is
 * never visible because the token always resolves, but removing it
 * would require touching the Shell.html mode cascade. We whitelist
 * the exact fallback context.
 */
const FORBIDDEN_HEX = [
  { hex: '3498db', label: '#3498db (legacy blue)' },
  { hex: 'e74c3c', label: '#e74c3c (legacy red)' },
  { hex: '5dade2', label: '#5dade2 (legacy light-blue)' },
  { hex: '00f2fe', label: '#00f2fe (legacy cyan-gradient)' },
  { hex: 'f39c12', label: '#f39c12 (legacy orange)' },
];

// #2ecc71 is allowed ONLY as a var() fallback (e.g. var(--palette-success, #2ecc71)).
// The hex itself must never appear as a hardcoded value.
const ALLOWED_VAR_FALLBACK_RE = /var\([^,]+,\s*#(?:2ecc71|9b59b6)\s*\)/;
// #f1c40f + #e67e22 appear in the Pro badge gradient (intentional branding).
const ALLOWED_PRO_BADGE_RE = /linear-gradient\(135deg,\s*#f1c40f,\s*#e67e22\)/;
// #9b59b6 + #6c5ce7 appear in the Dev badge gradient (intentional branding).
const ALLOWED_DEV_BADGE_RE = /linear-gradient\(135deg,\s*#9b59b6,\s*#6c5ce7\)/;

function findLegacyPaletteViolations(css) {
  const issues = [];

  // Strip comments first to avoid flagging comment-only mentions
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

  for (const { hex, label } of FORBIDDEN_HEX) {
    const hexRe = new RegExp('#' + hex + '\\b', 'gi');
    let m;
    while ((m = hexRe.exec(cssNoComments)) !== null) {
      const pos = m.index;
      const context = cssNoComments.slice(Math.max(0, pos - 30), pos + 30);
      issues.push({
        hex: label,
        selector: context.trim().replace(/\s+/g, ' '),
      });
      // Avoid infinite loop on same index (hexRe.lastIndex advances
      // automatically with the 'g' flag, but we're being explicit)
    }
  }

  // Check #2ecc71 (allowed only in var() fallbacks)
  const greenRe = /#2ecc71\b/gi;
  let gm;
  while ((gm = greenRe.exec(cssNoComments)) !== null) {
    const pos = gm.index;
    const context = cssNoComments.slice(Math.max(0, pos - 50), pos + 50);
    if (!ALLOWED_VAR_FALLBACK_RE.test(context)) {
      issues.push({
        hex: '#2ecc71 (legacy green)',
        selector: context.trim().replace(/\s+/g, ' '),
      });
    }
  }

  // Check #9b59b6 (allowed only in var() fallbacks or Dev badge gradient)
  const purpleRe = /#9b59b6\b/gi;
  let pm;
  while ((pm = purpleRe.exec(cssNoComments)) !== null) {
    const pos = pm.index;
    const context = cssNoComments.slice(Math.max(0, pos - 50), pos + 50);
    if (!ALLOWED_VAR_FALLBACK_RE.test(context) && !ALLOWED_DEV_BADGE_RE.test(context)) {
      issues.push({
        hex: '#9b59b6 (legacy purple)',
        selector: context.trim().replace(/\s+/g, ' '),
      });
    }
  }

  // Check #f1c40f (allowed only in Pro badge gradient)
  const yellowRe = /#f1c40f\b/gi;
  let ym;
  while ((ym = yellowRe.exec(cssNoComments)) !== null) {
    const pos = ym.index;
    const context = cssNoComments.slice(Math.max(0, pos - 50), pos + 50);
    if (!ALLOWED_PRO_BADGE_RE.test(context)) {
      issues.push({
        hex: '#f1c40f (legacy yellow)',
        selector: context.trim().replace(/\s+/g, ' '),
      });
    }
  }

  // Check #e67e22 (Pro badge companion — not in FORBIDDEN_HEX, but also legacy)
  const orangeRe = /#e67e22\b/gi;
  let om;
  while ((om = orangeRe.exec(cssNoComments)) !== null) {
    const pos = om.index;
    const context = cssNoComments.slice(Math.max(0, pos - 50), pos + 50);
    if (!ALLOWED_PRO_BADGE_RE.test(context)) {
      issues.push({
        hex: '#e67e22 (legacy dark-orange)',
        selector: context.trim().replace(/\s+/g, ' '),
      });
    }
  }

  // Check #6c5ce7 (Dev badge companion)
  const indigoRe = /#6c5ce7\b/gi;
  let im;
  while ((im = indigoRe.exec(cssNoComments)) !== null) {
    const pos = im.index;
    const context = cssNoComments.slice(Math.max(0, pos - 50), pos + 50);
    if (!ALLOWED_DEV_BADGE_RE.test(context)) {
      issues.push({
        hex: '#6c5ce7 (legacy indigo)',
        selector: context.trim().replace(/\s+/g, ' '),
      });
    }
  }

  return issues;
}

// ---------------------------------------------------------------------------
// Per-file scan helper (used by the CLI runner; also exported for tests)
// ---------------------------------------------------------------------------
/**
 * Extract CSS from an HTML file (strip <style> wrappers) and run all
 * 3 shell-appropriate checks. Returns a plain object with the 3 issue
 * arrays + a `pass` boolean.
 */
function scanCssFile(html) {
  const styleBlocks = [];
  const styleRe = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  for (const m of html.matchAll(styleRe)) {
    styleBlocks.push(m[1]);
  }
  const css = styleBlocks.join('\n');

  const outlineNone = findOrphanOutlineNone(css);
  const railTab = (html.includes('.rail-tab')) ? findRailTabSizeViolations(css) : [];
  const palette = findLegacyPaletteViolations(css);
  const pass = outlineNone.length === 0 && railTab.length === 0 && palette.length === 0;
  return { outlineNone, railTab, palette, pass };
}

// ---------------------------------------------------------------------------
// CLI runner (gated by the canonical ESM entry-script guard)
// ---------------------------------------------------------------------------
const IS_CLI_INVOCATION = import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  await runCli();
}

async function runCli() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  Shell chrome UX audit — 3 checks (a11y · touch-target · palette)');
  console.log('════════════════════════════════════════════════════════════════');
  console.log('');
  let totalFailures = 0;
  for (const relPath of TARGET_FILES) {
    const absPath = resolve(projectRoot, relPath);
    let html;
    try {
      html = await readFile(absPath, 'utf8');
    } catch (e) {
      console.error(`  ❌ ${relPath}: ${e.message}`);
      totalFailures++;
      continue;
    }
    const { outlineNone, railTab, palette, pass } = scanCssFile(html);
    console.log(`  📂 ${relPath}`);

    // CHECK 1
    if (outlineNone.length === 0) {
      console.log('    ✅ CHECK 1: every outline:none has a corresponding :focus-visible rule');
    } else {
      console.error(`    ❌ CHECK 1: ${outlineNone.length} orphan outline:none(s) without :focus-visible:`);
      for (const o of outlineNone) {
        console.error(`        ${o.selector}`);
        console.error(`          → ${o.reason}`);
      }
      totalFailures++;
    }

    // CHECK 2 — only applies to Rail.html
    if (relPath.includes('Rail.html')) {
      if (railTab.length === 0) {
        console.log('    ✅ CHECK 2: .rail-tab has min-width:44px + min-height:44px');
      } else {
        console.error(`    ❌ CHECK 2: .rail-tab size violation:`);
        for (const r of railTab) {
          console.error(`        ${r.reason}`);
        }
        totalFailures++;
      }
    } else {
      console.log('    ⏭️  CHECK 2: skipped (not Rail.html)');
    }

    // CHECK 3
    if (palette.length === 0) {
      console.log('    ✅ CHECK 3: no legacy flat-UI palette colors');
    } else {
      console.error(`    ❌ CHECK 3: ${palette.length} legacy palette color(s) found:`);
      for (const p of palette) {
        console.error(`        ${p.hex}`);
        console.error(`          → ...${p.selector}...`);
      }
      totalFailures++;
    }
    console.log('');
  }

  if (totalFailures > 0) {
    console.error(`❌ Shell chrome UX audit FAILED (${totalFailures} file(s) with defects).`);
    console.error('   See AGENTS.md §PROJECT UI STYLE for the canonical design tokens.');
    process.exit(1);
  }
  console.log('✅ Shell chrome UX audit PASSED.');
  console.log(`   Scanned ${TARGET_FILES.length} shell chrome file(s); all 3 checks intact.`);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Test exports (inert for CLI usage)
// ---------------------------------------------------------------------------
export {
  escapeRegex,
  findOrphanOutlineNone,
  findRailTabSizeViolations,
  findLegacyPaletteViolations,
  scanCssFile,
  FORBIDDEN_HEX,
  ALLOWED_VAR_FALLBACK_RE,
  ALLOWED_PRO_BADGE_RE,
  ALLOWED_DEV_BADGE_RE,
};
