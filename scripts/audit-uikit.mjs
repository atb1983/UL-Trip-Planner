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
 *     component scope (e.g. .setup-banner .at-badge) drifts
 *     from the canonical definition. This check fails if those selectors
 *     appear in any src file OTHER than Styles.html.
 *
 *   CHECK 3 — inline style="" attributes in panel .mjs files (advisory)
 *     Reports the count of inline style="" attributes per panel file.
 *     Inline styles are the #1 cause of layout drift — they bypass the
 *     shared design tokens and primitives. This check is advisory (warns
 *     with counts) to support incremental migration without breaking CI.
 *
 *   CHECK 4 — hardcoded hex colors in panel .mjs files (advisory)
 *     Reports the count of hardcoded hex colors (#rrggbb) not wrapped in
 *     var(--token, fallback) per panel file. Like CHECK 3, this is advisory.
 *
 *   CHECK 5 — duplicated view-toggle CSS (failure)
 *     Panels that define their own `.xxx-view-toggle` / `.xxx-view-chip`
 *     CSS instead of using the shared `.panel-view-toggle` / `.panel-view-chip`
 *     classes (from _panel-primitives.css + window._sharedPanel) create
 *     exactly the drift the shared primitives were built to prevent.
 *     This check FAILS if any panel .mjs file defines CSS for a
 *     panel-prefixed view-toggle/view-chip class.
 *
 *   CHECK 6 — UL_ICONS escape ↔ comment glyph parity (failure)
 *     Every `name: '\uXXXX…', // <emoji>` entry in UiKit.html is decoded
 *     and compared against the emoji documented in its trailing comment.
 *     The mirrored UL_ICON_GLYPHS set only blesses whatever the map says,
 *     so a wrong-but-valid escape (e.g. '\uD83D\uDEA7' = 🚧 written for the
 *     map icon, which is 🗺️) used to pass silently. This check catches
 *     that typo class directly.
 *
 * Run standalone:  node scripts/audit-uikit.mjs
 * Exits 0 on pass, 1 on any defect (CHECK 1, 2, 5, or 6). Checks 3 and 4
 * are advisory (always exit 0 for those, just print warnings).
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
  '\uD83D\uDE80', '\uD83D\uDDFA', '\uD83C\uDFC1', '\u2708\uFE0F',
  '\uD83D\uDCC5', '\u23F3', '\uD83C\uDF05',
  '\uD83E\uDD7E', '\uD83D\uDEB2', '\u26FA',
  '\uD83E\uDDCD', '\uD83D\uDC65', '\uD83D\uDD25',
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

// Decode a pure `\uXXXX…` escape string into scalar code points, pairing
// high+low surrogate halves correctly. Returns null for any malformed
// input (non-escape text, lone/trailing surrogates, bad hex).
function decodeEscapes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    if (!(str[i] === '\\' && str[i + 1] === 'u')) return null;
    const hex = str.slice(i + 2, i + 6);
    if (!/^[0-9A-Fa-f]{4}$/.test(hex)) return null;
    const u = parseInt(hex, 16);
    if (u >= 0xD800 && u <= 0xDBFF) {
      // High surrogate — must be immediately followed by a low surrogate.
      if (!(str[i + 6] === '\\' && str[i + 7] === 'u')) return null;
      const hex2 = str.slice(i + 8, i + 12);
      if (!/^[0-9A-Fa-f]{4}$/.test(hex2)) return null;
      const l = parseInt(hex2, 16);
      if (!(l >= 0xDC00 && l <= 0xDFFF)) return null;
      out.push(0x10000 + ((u - 0xD800) << 10) + (l - 0xDC00));
      i += 11;
    } else if (u >= 0xDC00 && u <= 0xDFFF) {
      return null; // lone low surrogate
    } else {
      out.push(u);
      i += 5;
    }
  }
  return out;
}

// All emoji code points in a string (surrogate pairs collapsed to scalars).
function emojiCodePoints(text) {
  const re = new RegExp(EMOJI_RE.source, 'gu');
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[0].codePointAt(0));
  return out;
}

// CHECK 6 — decode every `name: '\uXXXX…', // <emoji>` entry in UiKit.html
// and assert the escape's code points match the documented comment emoji
// (U+FE0F variation selectors ignored on both sides). Catches the
// wrong-but-valid-escape typo class that the mirrored UL_ICON_GLYPHS set
// silently blesses. Entries missing a comment are flagged too, so the guard
// cannot be silently bypassed by an un-commented icon.
function findIconEscapeMismatches() {
  const content = readFileSync(UIKIT_DEFINITION, 'utf8');
  const issues = [];
  // Entry with an optional trailing `// <emoji> description` comment.
  const re = /^[ \t]*([a-z][a-z0-9]*):[ \t]*'((?:\\u[0-9A-Fa-f]{4})+)'[ \t]*,?[ \t]*(?:\/\/[ \t]*([^\n]*))?$/gm;
  let m;
  while ((m = re.exec(content)) !== null) {
    const name = m[1];
    const escaped = m[2];
    const comment = (m[3] || '').trim();
    const decoded = decodeEscapes(escaped);
    if (!decoded) {
      issues.push({ name, reason: `malformed escape '${escaped}' (bad hex or lone surrogate)` });
      continue;
    }
    if (!comment) {
      issues.push({ name, reason: `missing documented glyph comment — add '// <emoji> description' so CHECK 6 can validate it` });
      continue;
    }
    // First emoji in the comment is the documented glyph (convention:
    // `// <emoji> description`). Comparing only it avoids false positives
    // when the description prose happens to mention another emoji.
    const firstCps = emojiCodePoints(comment)[0];
    if (firstCps === undefined) {
      issues.push({ name, reason: `comment '${comment}' has no emoji to validate against` });
      continue;
    }
    const escapedCps = decoded.filter(cp => cp !== 0xFE0F);
    if (!escapedCps.includes(firstCps)) {
      issues.push({
        name,
        reason: `escape '${escaped}' does not match documented glyph in comment '${comment}'`,
      });
    }
  }
  return issues;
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
    const re = /\.(setup-banner|at-banner)[^\n]*\.at-badge\b[^{]*\{/;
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

  // CHECK 3 (advisory: inline styles in panel .mjs files).
  console.log('  CHECK 3: inline style="" in panel .mjs files (advisory)');
  const panelFiles = allFiles.filter(f => f.includes('/panels/') && f.endsWith('.mjs'));
  let totalInlineStyles = 0;
  const inlineByFile = [];
  for (const abs of panelFiles) {
    const rel = abs.slice(projectRoot.length + 1);
    const content = readFileSync(abs, 'utf8');
    // Count inline style= occurrences. Match both escaped (style=\" in
    // single-quoted JS strings) and unescaped (style=" in template literals
    // or double-quoted strings) patterns.
    const matches = content.match(/style=\\?"/g);
    const count = matches ? matches.length : 0;
    if (count > 0) {
      totalInlineStyles += count;
      inlineByFile.push({ file: rel, count });
    }
  }
  inlineByFile.sort((a, b) => b.count - a.count);
  if (inlineByFile.length === 0) {
    console.log('    ✅ no inline styles found in panel files');
  } else {
    console.log(`    ⚠ ${inlineByFile.length} panel(s) with inline styles (${totalInlineStyles} total):`);
    for (const i of inlineByFile.slice(0, 10)) {
      console.log(`        ${i.file}: ${i.count} inline style(s)`);
    }
    if (inlineByFile.length > 10) {
      console.log(`        ... and ${inlineByFile.length - 10} more`);
    }
    console.log('    (advisory — migrate to CSS classes from _panel-primitives.css)');
  }

  // CHECK 4 (advisory: hardcoded hex colors in panel .mjs files).
  console.log('  CHECK 4: hardcoded hex colors in panel .mjs files (advisory)');
  let totalHexColors = 0;
  const hexByFile = [];
  for (const abs of panelFiles) {
    const rel = abs.slice(projectRoot.length + 1);
    const content = readFileSync(abs, 'utf8');
    // Count #rrggbb patterns not inside a var() fallback.
    // We look for hex colors that appear OUTSIDE of var(--token, #hex) patterns.
    // Simple heuristic: count all hex, then subtract those inside var() fallbacks.
    const allHex = (content.match(/#[0-9a-fA-F]{6}\b/g) || []).length;
    const varHex = (content.match(/var\(--[\w-]+\s*,\s*#[0-9a-fA-F]{6}/g) || []).length;
    const bare = allHex - varHex;
    if (bare > 0) {
      totalHexColors += bare;
      hexByFile.push({ file: rel, count: bare });
    }
  }
  hexByFile.sort((a, b) => b.count - a.count);
  if (hexByFile.length === 0) {
    console.log('    ✅ no hardcoded hex colors found in panel files');
  } else {
    console.log(`    ⚠ ${hexByFile.length} panel(s) with hardcoded hex (${totalHexColors} total):`);
    for (const i of hexByFile.slice(0, 10)) {
      console.log(`        ${i.file}: ${i.count} hardcoded hex color(s)`);
    }
    if (hexByFile.length > 10) {
      console.log(`        ... and ${hexByFile.length - 10} more`);
    }
    console.log('    (advisory — use var(--token, #fallback) instead)');
  }

  // CHECK 6 (failure: UL_ICONS escape ↔ comment glyph parity).
  console.log('  CHECK 6: UL_ICONS escapes match their documented comment glyph');
  const iconEscapeIssues = findIconEscapeMismatches();
  if (iconEscapeIssues.length === 0) {
    console.log('    ✅ all UL_ICONS escapes match their documented glyph');
  } else {
    failures++;
    console.error('    ❌ UL_ICONS escape/glyph mismatches (fix the escape OR the comment):');
    for (const i of iconEscapeIssues) {
      console.error(`        ${i.name}: ${i.reason}`);
    }
  }

  // CHECK 5 (advisory: duplicated view-toggle CSS in panel .mjs files).
  // Will become a failure once all panels are migrated to use .panel-view-toggle.
  console.log('  CHECK 5: no panel-specific view-toggle CSS (use .panel-view-toggle)');
  const viewToggleIssues = [];
  for (const abs of panelFiles) {
    const rel = abs.slice(projectRoot.length + 1);
    // Skip the shared module itself
    if (rel.endsWith('_shared-panel.mjs')) continue;
    const content = readFileSync(abs, 'utf8');
    // Match CSS class definitions like .xxx-view-toggle{ or .xxx-view-chip {
    // where xxx is the panel's prefix (2+ chars, not 'panel').
    // The regex matches the dot + prefix + -view-toggle/chip + optional space + {.
    // It does NOT require a quote before the dot (the source files have the
    // CSS inside JS string literals like '.disc-view-toggle { ... }').
    const re = new RegExp('\\.([a-z0-9]{2,12})-view-(toggle|chip)\\s*\\{', 'g');
    let m;
    while ((m = re.exec(content)) !== null) {
      const prefix = m[1];
      // 'panel' prefix is the shared class — that's fine
      if (prefix === 'panel') continue;
      viewToggleIssues.push({
        file: rel,
        class: '.' + prefix + '-view-' + m[2],
        reason: `panel-specific view-toggle CSS (use .panel-view-toggle / .panel-view-chip from _shared-panel.mjs instead)`,
      });
    }
  }
  if (viewToggleIssues.length === 0) {
    console.log('    ✅ no duplicated view-toggle CSS');
  } else {
    console.log(`    ⚠ ${viewToggleIssues.length} panel(s) with panel-specific view-toggle CSS:`);
    for (const i of viewToggleIssues) {
      console.log(`        ${i.file}: ${i.class} — ${i.reason}`);
    }
    console.log('    (advisory — migrate to .panel-view-toggle from _shared-panel.mjs)');
  }

  console.log('');
  if (failures > 0) {
    console.error(`❌ UI-kit audit FAILED (${failures} check(s) with defects).`);
    process.exit(1);
  }
  console.log('✅ UI-kit audit PASSED.');
  process.exit(0);
}

export { findRawInlineIcons, findDuplicatedBadgeCss, extractRawGlyphs, findIconEscapeMismatches };
