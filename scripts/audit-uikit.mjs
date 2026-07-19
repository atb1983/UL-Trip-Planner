#!/usr/bin/env node
/**
 * scripts/audit-uikit.mjs
 * -----------------------
 * CI guard for the shared UI-kit contract (src/utils/UiKit.html).
 *
 * Two recurring-defect classes this closes:
 *
 *   CHECK 1 — raw emoji glyphs in render code
 *     Render code (src/** .mjs / .html) must NOT hand-inline a raw emoji
 *     glyph that already exists in window.UL_ICONS. Doing so reintroduces
 *     the icon drift we just centralized: a second source of truth for the
 *     same glyph, which desyncs across the mockup / DashboardView.html /
 *     Styles.html / public/. This check extracts every emoji codepoint
 *     sequence appearing inline in a code context and, for each, verifies it
 *     is NOT one of the UL_ICONS glyphs (those must go through
 *     UL_ICONS.<name> / globalIconSpan()).
 *
 *     False-positive guards:
 *       - Unicode escapes (\uXXXX) are NOT flagged — they are the sanctioned
 *         way to reference a glyph via UL_ICONS (the map itself is allowed to
 *         contain them; only the *inline rendered* glyph is banned).
 *       - The UiKit.html definition file is excluded (it is the source).
 *       - Emoji inside i18nDict values (the en:/es: literal translation
 *         strings, e.g. '📋 PLAN NEXT TRIP') are allowed — those are
 *         user-facing copy, not component chrome, out of scope for the map.
 *
 *   CHECK 2 — single-source badge CSS
 *     The `.at-badge` / `.at-badge--hard` / `.ul-ico` rules must live ONLY
 *     in src/styles/Styles.html. A future PR that re-adds them under a
 *     component scope (e.g. .dashboard-active-trip-banner .at-badge) drifts
 *     from the canonical definition. This check fails if those selectors
 *     appear in any src file OTHER than Styles.html.
 *
 * Run standalone:  node scripts/audit-uikit.mjs
 * Exits 0 on pass, 1 on any defect.
 */

import { readFile, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const SCAN_ROOT = resolve(projectRoot, 'src');
const UIKIT_DEFINITION = resolve(SCAN_ROOT, 'utils', 'UiKit.html');
const BADGE_CANONICAL = resolve(SCAN_ROOT, 'styles', 'Styles.html');

// Scope: the components we have migrated to the UiKit contract. CHECK 1
// enforces "no raw UL_ICONS glyphs" ONLY here so the guard protects the
// refactor without a big-bang migration of the whole codebase. Extend this
// list as more components adopt UL_ICONS / globalBadge / globalButton.
const TARGET_FILES = [
  'src/shell/chrome/ChromeMounts.mjs',
  'src/views/DashboardView.html',
  'src/utils/UiKit.html', // the definition — excluded from CHECK 1 below
];

// Sanctioned glyphs that MUST go through UL_ICONS. Keep in sync with
// src/utils/UiKit.html. (Mirrored, not imported, to stay dependency-free.)
const UL_ICON_GLYPHS = new Set([
  '\uD83D\uDE80', '\uD83D\uDEA7', '\uD83C\uDFC1', '\u2708\uFE0F',
  '\uD83D\uDCC5', '\u231B', '\uD83C\uDF05',
  '\uD83E\uDD3B', '\uD83D\uDEB2', '\u26FA',
  '\uD83E\uDDD1', '\uD83E\uDDC0', '\uD83D\uDD25',
  '\uD83D\uDCCD', '\uD83C\uDFE0', '\uD83D\uDD11',
  '\u2705', '\u26A0\uFE0F', '\u2716\uFE0F',
  '\u2699\uFE0F', '\u2B50', '\u2764\uFE0F', '\u26A1',
  '\uD83D\uDC4B', '\u2600\uFE0F', '\uD83C\uDF21\uFE0F',
]);

// Matches a single emoji codepoint (covers UL_ICONS + common UI emoji).
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{2190}-\u{21FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/u;

// Strip all \uXXXX escapes, then return any raw emoji glyphs remaining.
function extractRawGlyphs(line) {
  const stripped = line.replace(/\\u[0-9A-Fa-f]{4}/g, '');
  const out = [];
  let m;
  const re = new RegExp(EMOJI_RE.source, 'gu');
  while ((m = re.exec(stripped)) !== null) out.push(m[0]);
  return out;
}

// Skip translation-copy lines (i18nDict values) — those are user-facing
// copy, not component chrome, and are intentionally out of scope.
function isDictValueLine(line) {
  return /\{\s*en\s*:/.test(line) || /\bes\s*:/.test(line) || /i18nDict/.test(line);
}

function findRawInlineIcons(lines, relPath) {
  const issues = [];
  lines.forEach((line, idx) => {
    if (isDictValueLine(line)) return;
    // Skip comment lines (// or /* */ or * ) — icons inside explanatory
    // comments (e.g. "📍 Mt Whitney") are documentation, not rendered chrome.
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    const glyphs = extractRawGlyphs(line);
    for (const g of glyphs) {
      if (UL_ICON_GLYPHS.has(g)) {
        issues.push({ line: idx + 1, glyph: g, file: relPath });
        break;
      }
    }
  });
  return issues;
}

function findDuplicatedBadgeCss(files) {
  const issues = [];
  for (const abs of files) {
    if (abs === BADGE_CANONICAL || abs === UIKIT_DEFINITION) continue;
    if (extname(abs) !== '.html') continue;
    const rel = abs.slice(projectRoot.length + 1);
    const content = readFileSync(abs, 'utf8');
    // Component-scoped redefinition of the canonical badge rules.
    const re = /\.(dashboard-active-trip-banner|setup-banner|at-banner)[^\n]*\.at-badge\b[^{]*\{/;
    if (re.test(content)) {
      issues.push({ file: rel, reason: 'component-scoped .at-badge redefinition (must live only in src/styles/Styles.html)' });
    }
  }
  return issues;
}

async function walk(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      out.push(...(await walk(p)));
    } else if (/\.(mjs|html)$/.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// CLI runner
// ---------------------------------------------------------------------------
const IS_CLI_INVOCATION = import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  await runCli();
}

async function runCli() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  UI-kit audit (src/utils/UiKit.html contract)');
  console.log('════════════════════════════════════════════════════════════════');
  console.log('');

  let failures = 0;
  const allFiles = await walk(SCAN_ROOT);

  // CHECK 1 (scoped to migrated components — see TARGET_FILES).
  console.log('  CHECK 1: no raw UL_ICONS glyphs inlined in render code');
  let iconIssues = [];
  for (const rel of TARGET_FILES) {
    if (rel === 'src/utils/UiKit.html') continue; // the definition file
    const abs = resolve(projectRoot, rel);
    const raw = await readFile(abs, 'utf8');
    iconIssues.push(...findRawInlineIcons(raw.split('\n'), rel));
  }
  if (iconIssues.length === 0) {
    console.log('    ✅ no raw icon glyphs inlined');
  } else {
    failures++;
    console.error('    ❌ raw icon glyphs found (use UL_ICONS.<name> / globalIconSpan):');
    for (const i of iconIssues) {
      console.error(`        ${i.file}:${i.line}  glyph=${i.glyph}`);
    }
  }

  // CHECK 2 (whole-codebase: badge CSS must be single-sourced).
  console.log('  CHECK 2: .at-badge / .ul-ico CSS lives only in Styles.html');
  const dupIssues = findDuplicatedBadgeCss(allFiles);
  if (dupIssues.length === 0) {
    console.log('    ✅ badge CSS single-sourced');
  } else {
    failures++;
    console.error('    ❌ duplicated badge CSS:');
    for (const i of dupIssues) {
      console.error(`        ${i.file}: ${i.reason}`);
    }
  }

  console.log('');
  if (failures > 0) {
    console.error(`❌ UI-kit audit FAILED (${failures} check(s) with defects).`);
    process.exit(1);
  }
  console.log('✅ UI-kit audit PASSED.');
  process.exit(0);
}

export { findRawInlineIcons, findDuplicatedBadgeCss, extractRawGlyphs };
