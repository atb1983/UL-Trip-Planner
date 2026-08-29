#!/usr/bin/env node
/**
 * scripts/audit-important.mjs
 *
 * Audits !important usage across CSS files and HTML/CSS content in src/.
 * Reports any !important declarations that are NOT in the allowlist.
 *
 * The allowlist captures known justified uses: JS-driven toggles where
 * !important is genuinely required (floating tooltips, modal panels,
 * dynamic severity colors, universal utility classes).
 *
 * Usage:
 *   node scripts/audit-important.mjs        # check for new !important
 *   node scripts/audit-important.mjs --list  # list all !important locations
 *   node scripts/audit-important.mjs --show-patterns  # print unique !important patterns for allowlist review
 *
 * Exit code:
 *   0 — no new !important outside allowlist
 *   1 — new !important found (blocking)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// ── Allowlist: patterns that are genuinely justified ───────────────
// Each entry is a regex that matches a justified !important declaration.
// Add new entries here when introducing a justified use.
const ALLOWLIST = [
  // JS-controlled floating tooltip visibility (body-appended, must win against inline styles)
  /\.floating-tooltip.*!important/,
  /\.floating-tooltip\.visible.*!important/,
  /\.location-tooltip\.floating-tooltip.*!important/,

  // Shared-modal panel variant (JS in-flow surface — must override position:fixed base)
  /\.shared-modal-overlay\.panel.*!important/,
  /\.shared-modal-overlay\.panel .shared-modal-card.*!important/,
  /\.shared-modal-overlay\.panel \.smc-body.*!important/,
  /\.shared-modal-overlay\.panel \.smc-header.*!important/,

  // Universal hidden utility class
  /\.hidden\s*\{[^}]*display:\s*none\s*!important/,

  // prefers-reduced-motion override (must win against all animation declarations)
  /@media\s*\(prefers-reduced-motion:\s*reduce\).*!important/,
  /prefers-reduced-motion.*animation.*!important/,
];

// ── Scan for !important ───────────────────────────────────────────
function scanFile(filePath) {
  const ext = path.extname(filePath);
  if (!['.html', '.css', '.mjs'].includes(ext)) return [];
  if (filePath.includes('node_modules') || filePath.includes('public/')) return [];

  const content = fs.readFileSync(filePath, 'utf8');
  const results = [];

  if (ext === '.css') {
    // Direct CSS files
    const lines = content.split('\n');
    lines.forEach((line, i) => {
      if (line.includes('!important') && !line.trim().startsWith('/*') && !line.trim().startsWith('*')) {
        results.push({ file: filePath, line: i + 1, text: line.trim() });
      }
    });
  } else if (ext === '.html') {
    // Extract <style> blocks
    const styleBlocks = content.match(/<style[^>]*>([\s\S]*?)<\/style>/gi);
    if (styleBlocks) {
      for (const block of styleBlocks) {
        const lines = block.split('\n');
        lines.forEach((line, i) => {
          if (line.includes('!important') && !line.trim().startsWith('/*') && !line.trim().startsWith('*') && !line.trim().startsWith('<!--')) {
            results.push({ file: filePath, line: i + 1, text: line.trim() });
          }
        });
      }
    }
  } else if (ext === '.mjs') {
    // Check template literals and string concatenations for !important
    const lines = content.split('\n');
    lines.forEach((line, i) => {
      // Look for !important in strings (template literals or concatenation)
      if (line.includes('!important') && (line.includes('`') || line.includes("'") || line.includes('"') || line.includes('+'))) {
        results.push({ file: filePath, line: i + 1, text: line.trim() });
      }
    });
  }

  return results;
}

function scanDirectory(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const name of fs.readdirSync(dir)) {
    const filePath = path.join(dir, name);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      if (!name.startsWith('.') && name !== 'node_modules' && name !== 'public') {
        scanDirectory(filePath, results);
      }
    } else if (stat.isFile()) {
      const fileResults = scanFile(filePath);
      results.push(...fileResults);
    }
  }
  return results;
}

// ── Check if a result matches the allowlist ───────────────────────
function isAllowed(text) {
  for (const pattern of ALLOWLIST) {
    if (pattern.test(text)) return true;
  }
  return false;
}

// ── Main ─────────────────────────────────────────────────────────
function main() {
  const listMode = process.argv.includes('--list');
  const updateMode = process.argv.includes('--show-patterns');

  const results = scanDirectory(path.join(ROOT, 'src'));

  if (listMode) {
    console.log('\nAll ' + results.length + ' !important locations:\n');
    for (const r of results) {
      const rel = path.relative(ROOT, r.file);
      const flag = isAllowed(r.text) ? ' ✓' : ' ✗';
      console.log(`  ${flag}  ${rel}:${r.line}  ${r.text.slice(0, 80)}`);
    }
    console.log(`\nTotal: ${results.length} (${results.filter(r => isAllowed(r.text)).length} allowed, ${results.filter(r => !isAllowed(r.text)).length} unlisted)`);
    return;
  }

  if (updateMode) {
    // Output unique patterns for adding to allowlist
    const patterns = [...new Set(results.map(r => r.text))];
    console.log('\nUnique !important patterns (add to ALLOWLIST if justified):\n');
    for (const p of patterns.sort()) {
      const isAllowedFlag = isAllowed(p);
      console.log(`  ${isAllowedFlag ? '✓' : ' '}  ${p.slice(0, 100)}`);
    }
    return;
  }

  // Default mode: report unlisted !important
  const unlisted = results.filter(r => !isAllowed(r.text));

  if (unlisted.length === 0) {
    console.log('✅ All ' + results.length + ' !important occurrences are in the allowlist.');
    process.exit(0);
  } else {
    console.log('\n⚠️  ' + unlisted.length + ' !important occurrences NOT in allowlist:\n');
    for (const r of unlisted) {
      const rel = path.relative(ROOT, r.file);
      console.log(`  ${rel}:${r.line}`);
      console.log(`    ${r.text.slice(0, 100)}`);
      console.log();
    }
    console.log('To fix: replace with higher-specificity selectors, or add to ALLOWLIST in scripts/audit-important.mjs');
    process.exit(1);
  }
}

main();
