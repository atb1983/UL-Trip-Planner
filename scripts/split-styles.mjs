#!/usr/bin/env node
/**
 * scripts/split-styles.mjs
 *
 * Splits src/styles/Styles.html into focused partial CSS files under
 * src/styles/styles/, then rewrites Styles.html to use @import.
 *
 * Usage:
 *   node scripts/split-styles.mjs        # dry-run (print what would happen)
 *   node scripts/split-styles.mjs --apply # actually split and rewrite
 *
 * Uses CSS comment markers as section boundaries. Each comment like
 * `/* Toast Notification *／` marks the start of a section.
 * Lines between section markers are grouped into sections.
 * Lines before any marker go into _misc (should be minimal).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const STYLES_FILE = path.join(ROOT, 'src', 'styles', 'Styles.html');
const STYLES_DIR = path.join(ROOT, 'src', 'styles', 'styles');

// ── Section definitions by comment marker pattern ────────────────
// Each section has a name and an array of comment patterns that mark
// its start. The first matching section claims the line.
// Also includes a `keepTogether` flag for sections that should not
// be split (like the :root block which spans multiple sections).
const SECTION_MARKERS = [
  { name: '_fonts',          markers: [/@font-face\s*\{/] },
  { name: '_tokens',         markers: [/PHASE_46_CRITICAL_CSS_CANONICAL_SOURCE/, /^:root\s*\{/, /^    :root\s*\{/] },
  { name: '_base',           markers: [/AUTHORITATIVE body/, /Single source of truth for the app/] },
  { name: '_cards',          markers: [/Advice Dashboard|\.advice-card/, /\.advice-warning/, /\.advice-/,
                                        /\.briefing-header/, /Mission Briefing/, /\.briefing-/,
                                        /Ground Hazard/, /\.hazard-alert-badge/,
                                        /Clickable Header/, /\.header-btn/,
                                        /\.status-banner/, /Duration-Based Theme/,
                                        /Mission Success/, /Danger Override/,
                                        /Situation Sub-Card/, /\.situation-sub-card/,
                                        /\.card\s*\{$/, /Modern Card Style/] },
  { name: '_tooltips',       markers: [/Tooltip/, /\.score-tooltip/, /Generic Custom Tooltip/,
                                        /\.custom-tooltip/, /\.floating-tooltip/, /Tooltip Alignment/,
                                        /\.has-tooltip/, /Location Tooltip Specifics/, /\.tooltip-/,
                                        /\.active-mission-bg \.has-tooltip/] },
  { name: '_buttons',        markers: [/Segmented Control/, /\.segmented-control/, /\.tab-btn/,
                                        /Better Buttons/, /^button\s*\{/] },
  { name: '_forms',          markers: [/input,\s*select,\s*button\s*\{/, /^input\s*\{/, /^label\s*\{/,
                                        /\.embedded-search/] },
  { name: '_gear',           markers: [/\.gear-row/, /Packed Item/, /\.strike-label/,
                                        /\.gear-item-packable/, /\.category-footer/,
                                        /\.weight-breakdown/, /\.weight-tag/, /\.weight-clickable/,
                                        /Improved Missing Gear/, /\.ul-goal/,
                                        /Essentials & Extras/, /\.essentials-item/,
                                        /Extra Gear Row/, /\.gear-row-extra/,
                                        /\.eb-/] },
  { name: '_settings',       markers: [/Embedded Settings/, /\.settings-category/,
                                        /\.embedded-settings/, /Category/,
                                        /Highlight Pulse/, /\.category-nav/,
                                        /\.eb-check/, /\.eb-weight/] },
  { name: '_toast',          markers: [/Toast Notification/, /\.toast-notification/] },
  { name: '_skeleton',       markers: [/skeleton loader|skeleton-block/] },
  { name: '_animations',     markers: [/^    @keyframes|@keyframes difficulty|@keyframes pulse/,
                                        //* Confetti/, /#confetti-container/, /\.confetti/,
                                        /@keyframes row-entrance/,
                                        /@keyframes shimmer/, /@keyframes category-pulse/] },
  { name: '_weather',        markers: [/Weather Specific/, /\.daylight-bar/, /\.weather-/,
                                        /#card-cold/, /#card-peak/, /Weather Highlight/, /\.weather-grid/] },
  { name: '_stepper',        markers: [/Progress Stepper/, /\.mission-stepper/, /\.mission-step/,
                                        /\.step-circle/, /\.step-label/] },
  { name: '_mission-card',   markers: [/── Mission Card/, /\.active-mission-bg\s*\{/,
                                        /\.mission-card-/, /── Compact mission card/,
                                        /\.trip-log-history-card/] },
  { name: '_dashboard-widgets', markers: [/Dashboard/, /\.trip-history-widget/, /\.dashboard-/,
                                          /\.last-adventure/, /\.trip-prep/, /\.trip-quick/,
                                          /\.tips-widget/, /\.support-widget/, /\.sponsor/,
                                          /── Tips widget/, /── Sponsor widget/] },
  { name: '_overrides',     markers: [/PHASE 51 PR-N11/, /per-modal CSS/, /shared-modal/] },
  { name: '_shared-ui',     markers: [/Shared UI/, /UiKit/, /\.ul-ico/, /\.at-badge/, /\.up-section/] },
];

// ── Extract <style> blocks ──────────────────────────────────────
function extractStyleBlocks(content) {
  const blocks = [];
  let pos = 0;
  const styleOpenGlobal = /<style\b[^>]*>/gi;
  const styleCloseGlobal = /<\/style\s*>/gi;

  while (pos < content.length) {
    styleOpenGlobal.lastIndex = pos;
    const openMatch = styleOpenGlobal.exec(content);
    if (!openMatch) break;

    styleCloseGlobal.lastIndex = openMatch.index + openMatch[0].length;
    const closeMatch = styleCloseGlobal.exec(content);
    if (!closeMatch) break;

    const css = content.slice(openMatch.index + openMatch[0].length, closeMatch.index);
    blocks.push({ css, startIdx: openMatch.index, endIdx: closeMatch.index + closeMatch[0].length });
    pos = closeMatch.index + closeMatch[0].length;
  }
  return blocks;
}

// ── Find which section a line belongs to ─────────────────────────
function matchSection(line) {
  for (const section of SECTION_MARKERS) {
    for (const marker of section.markers) {
      if (marker.test(line)) return section;
    }
  }
  return null;
}

// ── Split a block's CSS into sections ────────────────────────────
function splitBlock(css, blockIndex) {
  const lines = css.split('\n');
  const sections = {};
  let currentSection = '_preamble'; // default for leading comments

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const matched = matchSection(line);

    if (matched) {
      currentSection = matched.name;
    }

    if (!sections[currentSection]) sections[currentSection] = [];
    sections[currentSection].push(line);
  }

  return sections;
}

// ── Main ─────────────────────────────────────────────────────────
function main() {
  const apply = process.argv.includes('--apply');

  if (!fs.existsSync(STYLES_FILE)) {
    console.error(`[split-styles] ERROR: ${STYLES_FILE} not found`);
    process.exit(1);
  }

  const content = fs.readFileSync(STYLES_FILE, 'utf8');
  const blocks = extractStyleBlocks(content);

  console.log(`[split-styles] Found ${blocks.length} <style> blocks`);

  // Split each block into sections
  const allSections = {};
  for (let i = 0; i < blocks.length; i++) {
    const blockSections = splitBlock(blocks[i].css, i);
    console.log(`  Block ${i + 1}: ${Object.keys(blockSections).length} sections`);
    for (const [name, lines] of Object.entries(blockSections)) {
      if (!allSections[name]) allSections[name] = [];
      allSections[name].push(...lines);
    }
  }

  // Filter out _preamble (empty or comments-only)
  if (allSections['_preamble']) {
    const preamble = allSections['_preamble'];
    const nonEmpty = preamble.filter(l => l.trim() && !l.trim().startsWith('/*') && !l.trim().startsWith('*') && !l.trim().startsWith('<!--'));
    if (nonEmpty.length === 0) {
      delete allSections['_preamble'];
    }
  }

  if (!apply) {
    console.log('\n[split-styles] DRY-RUN mode. Use --apply to write files.\n');
    const orderedSections = Object.keys(allSections).filter(n => n !== '_preamble').sort();
    console.log('Would create these partial CSS files:');
    for (const name of orderedSections) {
      const lines = allSections[name];
      console.log(`  ${name}.css  (${lines.length} lines)`);
    }
    return;
  }

  // ── Create directory ──────────────────────────────────────────
  if (!fs.existsSync(STYLES_DIR)) {
    fs.mkdirSync(STYLES_DIR, { recursive: true });
    console.log(`[split-styles] Created ${STYLES_DIR}/`);
  }

  // ── Write partial CSS files ──────────────────────────────────
  for (const [name, lines] of Object.entries(allSections)) {
    if (name === '_preamble') continue;
    const content = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const filePath = path.join(STYLES_DIR, `${name}.css`);
    fs.writeFileSync(filePath, content + '\n');
    console.log(`[split-styles] Wrote ${name}.css (${content.split('\n').length} lines)`);
  }

  // ── Rewrite Styles.html ──────────────────────────────────────
  const sectionOrder = [
    '_fonts', '_tokens', '_base', '_preamble',
    '_tooltips', '_cards',
    '_buttons', '_forms',
    '_gear', '_settings',
    '_toast', '_skeleton', '_animations',
    '_weather', '_stepper',
    '_mission-card', '_dashboard-widgets',
    '_overrides', '_shared-ui'
  ];

  const imports = [];
  for (const name of sectionOrder) {
    if (allSections[name]) {
      imports.push(`  @import './styles/${name}.css';`);
    }
  }

  // Add any remaining sections not in the order list
  for (const name of Object.keys(allSections).sort()) {
    if (!sectionOrder.includes(name) && name !== '_preamble') {
      imports.push(`  @import './styles/${name}.css';`);
    }
  }

  const newStylesHtml = `<style>\n${imports.join('\n')}\n</style>`;

  fs.writeFileSync(STYLES_FILE, newStylesHtml, 'utf8');
  console.log(`\n[split-styles] Updated ${STYLES_FILE}`);
  console.log('[split-styles] ✅ Split complete!');
  console.log('\n⚠️  Next steps:');
  console.log('  1. Run `npm run build` to verify no build errors');
  console.log('  2. Run `npm test` to verify no test regressions');
  console.log('  3. Verify the partial CSS files are correct');
}

main();
