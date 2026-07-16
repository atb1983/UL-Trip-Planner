#!/usr/bin/env node
/**
 * fix-script-html-comments.mjs — convert multi-line HTML comments to JS comments.
 * ==========================================================================
 * Per AGENTS.md §Known Gotcha "HTML Comments Inside <script> Blocks Leak Into JS":
 * `<!--` inside a `<script>` block is a single-line JS comment marker per ES spec.
 * Multi-line `<!-- ... -->` HTML comments inside script blocks leak post-newline
 * text as JS code, producing `Uncaught SyntaxError: expected expression, got '<'`.
 *
 * This script scans all .html files under src/ for multi-line
 * `<!-- ... -->` HTML comments inside `<script>` blocks and converts them
 * to equivalent JS block comments (slash-star ... star-slash).
 * Single-line `<!-- foo -->` is left alone (valid per ES spec).
 *
 * Idempotent: safe to re-run. Comments that have ALREADY been converted to
 * JS block comments are skipped (no double-conversion).
 *
 * Excludes (legitimate HTML comment contexts):
 *   - `<style>` blocks (CSS comments)
 *   - `<script type="application/ld+json">` (JSON-LD)
 *   - `<script type="text/template">` (template scripts)
 *   - HTML comments OUTSIDE of any tag (in plain HTML body context)
 *
 * Run:   node scripts/fix-script-html-comments.mjs [DIR ...]
 *        Default: scans src/. Pass public/ or a single file path to target other dirs.
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = __filename.substring(0, __filename.lastIndexOf('/'));
const ROOT = join(__dirname, '..');

const args = process.argv.slice(2);
const targetDirs = args.length > 0 ? args : ['src'];

function walkHtml(dir, acc = []) {
  let entries;
  try { entries = readdirSync(dir); } catch (_) { return acc; }
  for (const entry of entries) {
    const full = join(dir, entry);
    let st;
    try { st = statSync(full); } catch (_) { continue; }
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git' || entry === 'public') continue;
      walkHtml(full, acc);
    } else if (extname(entry) === '.html') {
      acc.push(full);
    }
  }
  return acc;
}

function lineOf(content, idx) {
  let line = 1;
  for (let i = 0; i < idx; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

// ─── Main: per-file fix ──────────────────────────────────────────────────────
let totalFixed = 0;
let totalFiles = 0;
const changes = []; // [{file, line, before, after}]

for (const dir of targetDirs) {
  const stat = (() => { try { return statSync(dir); } catch (_) { return null; } })();
  const files = stat && stat.isDirectory() ? walkHtml(dir) : (stat && stat.isFile() ? [dir] : []);
  for (const file of files) {
    totalFiles++;
    let content;
    try { content = readFileSync(file, 'utf-8'); } catch (_) { continue; }

    let newContent = content;
    let fileFixed = 0;

    // Walk every <script ...>...</script> block using DEPTH TRACKING.
    // A non-greedy regex fails when a <script> block contains a nested <script>
    // (e.g., via GAS includes that pull in files with their own script blocks).
    // The non-greedy match terminates at the FIRST </script>, even if that closer
    // is inside the included content. The depth counter below tracks <script open
    // vs </script close properly. See P1.3 nested-<script> gotcha.
    const tagRe = /<\/?script\b([^>]*)>/gi;
    let m;
    const edits = []; // [{start, end, replacement, line}]
    let depth = 0;
    let scriptStart = -1;
    let scriptAttrs = '';
    while ((m = tagRe.exec(content)) !== null) {
      const isClose = m[0].toLowerCase().startsWith('</');
      if (!isClose) {
        // Opening <script ...>
        if (depth === 0) {
          scriptStart = m.index;
          scriptAttrs = m[1];
        }
        depth++;
      } else {
        // Closing </script>
        if (depth > 0) {
          depth--;
          if (depth === 0) {
            // Defensive guard: </script> with no matching <script> opener (malformed
            // HTML). scriptStart stays -1 because no outer opener was ever seen.
            // Without this check, content.indexOf('>', -1) returns 0, bodyStart=1,
            // and we'd silently scan from byte 1. Skip instead.
            if (scriptStart < 0) continue;
            const tagClosureIdx = content.indexOf('>', scriptStart);
            const bodyStart = tagClosureIdx + 1;
            const body = content.substring(bodyStart, m.index);
            // Skip JSON-LD + text/template (legitimate HTML comment contexts)
            if (/type\s*=\s*["'](application\/ld\+json|text\/template)["']/i.test(scriptAttrs)) continue;

            // Within this script block, find every multi-line `<!-- ... -->` HTML comment.
            const commentRe = /<!--([\s\S]*?)-->/g;
            let cm;
            while ((cm = commentRe.exec(body)) !== null) {
              const commentBody = cm[1];
              if (!/\r|\n/.test(commentBody)) continue; // skip single-line — valid per ES spec
              const commentStart = bodyStart + cm.index;
              const commentEnd = commentStart + cm[0].length;
              const originalMatch = cm[0];
              // Preserve the comment body content; just swap the delimiters.
              // For multi-line, use slash-star ... star-slash which preserves newlines.
              const replacement = '/*' + commentBody + '*/';
              // Skip if already converted (idempotency) — check prefix/suffix rather than
              // trim() so hand-edited whitespace doesn't trigger double-conversion.
              if (originalMatch.startsWith('/*') && originalMatch.endsWith('*/')) continue;
              edits.push({
                start: commentStart,
                end: commentEnd,
                replacement,
                line: lineOf(content, commentStart),
                before: originalMatch.substring(0, 80) + (originalMatch.length > 80 ? '…' : ''),
                after: replacement.substring(0, 80) + (replacement.length > 80 ? '…' : ''),
              });
              fileFixed++;
            }
          }
        }
      }
    }

    if (fileFixed === 0) continue;

    // Apply edits in REVERSE order (last index first) so positions stay valid.
    edits.sort((a, b) => b.start - a.start);
    for (const e of edits) {
      newContent = newContent.substring(0, e.start) + e.replacement + newContent.substring(e.end);
    }
    writeFileSync(file, newContent, 'utf-8');
    totalFixed += fileFixed;
    changes.push({ file: file.replace(ROOT + '/', ''), fixed: fileFixed });
  }
}

// ─── Report ───────────────────────────────────────────────────────────────────
if (totalFixed === 0) {
  console.log(`OK fix-script-html-comments: nothing to fix (${totalFiles} files scanned, 0 multi-line HTML comments inside <script> blocks)`);
  process.exit(0);
}

console.log(`fix-script-html-comments: converted ${totalFixed} multi-line HTML comment(s) inside <script> blocks to JS block comments across ${changes.length} file(s):`);
console.log('');
for (const c of changes) {
  console.log(`  ${c.file}: ${c.fixed} comment(s) converted`);
}
console.log('');
console.log('Verify with: node scripts/audit-script-html-comments.mjs --ci');
console.log('Re-audit gate (per AGENTS.md): any future PR that adds an HTML comment inside a <script> block MUST run this fix script first.');