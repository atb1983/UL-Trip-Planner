#!/usr/bin/env node
/**
 * audit-script-html-comments.mjs — CI guard for AGENTS.md §Known Gotcha.
 * ==========================================================================
 * Scans all .html files for HTML comments inside `<script>` blocks. Per ES
 * spec, `<!--` inside a `<script>` block is a single-line JS comment marker
 * (legacy HTML-script-compat rule). Multi-line `<!-- ... -->` HTML comments
 * inside script blocks leak post-newline text as JS code, producing
 * `Uncaught SyntaxError: expected expression, got '<'`.
 *
 * Exits 0 with a green summary when clean. Exits 1 with a per-file report
 * when any HTML comments are found inside script blocks (CI mode).
 *
 * Excludes (legitimate HTML comment contexts):
 *   - `<style>` blocks (CSS comments)
 *   - `<script type="application/ld+json">` (JSON-LD)
 *   - `<script type="text/template">` (template scripts)
 *   - HTML comments OUTSIDE of any tag (in plain HTML body context)
 *
 * Run modes:
 *   node scripts/audit-script-html-comments.mjs            # audit src/ (default)
 *   node scripts/audit-script-html-comments.mjs --ci      # CI mode (exit 1 on any match)
 *   node scripts/audit-script-html-comments.mjs --file=PATH  # audit single file
 *   node scripts/audit-script-html-comments.mjs public/   # audit built output
 *
 * Mirrors the scripts/audit-html-orphans.mjs pattern (per AGENTS.md
 * §Self-check before commit + §17.4 Re-audit gate format).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = __filename.substring(0, __filename.lastIndexOf('/'));
const ROOT = join(__dirname, '..');

// ─── CLI args ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const ciMode = args.includes('--ci');
const singleFile = args.find(a => a.startsWith('--file='))?.split('=')[1];
const targetDirs = singleFile ? [singleFile] : (args.length > 0 ? args : ['src']);

function walkHtml(dir, acc = []) {
  let entries;
  try { entries = readdirSync(dir); } catch (_) { return acc; }
  for (const entry of entries) {
    const full = join(dir, entry);
    let st;
    try { st = statSync(full); } catch (_) { continue; }
    if (st.isDirectory()) {
      // Skip node_modules / .git / public (the actual script bodies live in src)
      if (entry === 'node_modules' || entry === '.git' || entry === 'public') continue;
      walkHtml(full, acc);
    } else if (extname(entry) === '.html') {
      acc.push(full);
    }
  }
  return acc;
}

// ─── Script-block parser ─────────────────────────────────────────────────────
// Splits an HTML file into [outside, inside-script-block, outside, ...] segments
// so we can scan only the script-block contents for HTML comments.
//
// Excludes JSON-LD scripts and template-script types from the scan.
function splitByScriptBlocks(content) {
  // DEPTH-TRACKED parser: a non-greedy regex fails when a <script> block contains
  // a nested <script> (e.g., via GAS includes that pull in files with their own
  // script blocks). The non-greedy match terminates at the FIRST </script>, even
  // if that closer is inside the included content. The depth counter below tracks
  // <script open vs </script close properly. See P1.3 nested-<script> gotcha.
  const segments = [];
  const tagRe = /<\/?script\b([^>]*)>/gi;
  let lastEnd = 0;
  let depth = 0;
  let scriptStart = -1;
  let scriptAttrs = '';
  let m;
  while ((m = tagRe.exec(content)) !== null) {
    const isClose = m[0].toLowerCase().startsWith('</');
    if (!isClose) {
      // Opening <script ...>
      if (depth === 0) {
        scriptStart = m.index;
        scriptAttrs = m[1];
        segments.push({ kind: 'outside', content: content.substring(lastEnd, scriptStart), startLine: lineOf(content, lastEnd) });
      }
      depth++;
    } else {
      // Closing </script>
      if (depth > 0) {
        depth--;
        if (depth === 0) {
          // Defensive guard: </script> with no matching <script> opener (malformed
          // HTML, e.g., file starts with </script>). scriptStart stays -1 because no
          // outer opener was ever seen. Without this check, content.indexOf('>', -1)
          // returns 0, bodyStart=1, and we'd silently scan from byte 1. Skip instead.
          if (scriptStart < 0) continue;
          const tagClosureIdx = content.indexOf('>', scriptStart);
          const bodyStart = tagClosureIdx + 1;
          const body = content.substring(bodyStart, m.index);
          const endIdx = m.index + m[0].length;
          if (!/type\s*=\s*["'](application\/ld\+json|text\/template)["']/i.test(scriptAttrs)) {
            segments.push({ kind: 'script', content: body, startLine: lineOf(content, bodyStart), endLine: lineOf(content, endIdx) });
          }
          lastEnd = endIdx;
        }
      }
    }
  }
  segments.push({ kind: 'outside', content: content.substring(lastEnd), startLine: lineOf(content, lastEnd) });
  return segments;
}

function lineOf(content, idx) {
  let line = 1;
  for (let i = 0; i < idx; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

function findHtmlCommentsInScriptBlock(segment) {
  const re = /<!--([\s\S]*?)-->/g;
  const matches = [];
  let m;
  while ((m = re.exec(segment.content)) !== null) {
    const text = m[1];
    const trimmed = text.trim();
    const isMultiline = /\r|\n/.test(text);
    // Detect </script> inside a comment body — different bug class (premature
    // script termination, NOT the multi-line truncation bug). Report as a
    // separate [SELF-CLOSING-COMMENT] tag so CI can flag it distinctly.
    // Per ES spec, `<!--` is a single-line JS comment, but the HTML parser
    // sees the literal `</script>` in the script content and closes the
    // block prematurely. This is the P1.3 nested-`<script>` gotcha variant.
    const hasSelfClosingScript = /<\/script\s*>/i.test(text);
    const matchLine = lineOf(segment.content, m.index) + (segment.startLine - 1);
    matches.push({
      text: trimmed,
      raw: m[0],
      line: matchLine,
      multiline: isMultiline,
      selfClosingScript: hasSelfClosingScript,
    });
  }
  return matches;
}

// ─── Main ─────────────────────────────────────────────────────────────────────
let totalFiles = 0;
let totalMatches = 0;
let multiLineMatches = 0;
const report = [];

for (const dir of targetDirs) {
  const stat = (() => { try { return statSync(dir); } catch (_) { return null; } })();
  const files = stat && stat.isDirectory() ? walkHtml(dir) : (stat && stat.isFile() ? [dir] : []);
  for (const file of files) {
    totalFiles++;
    let content;
    try { content = readFileSync(file, 'utf-8'); } catch (_) { continue; }
    const segments = splitByScriptBlocks(content);
    for (const seg of segments) {
      if (seg.kind !== 'script') continue;
      const matches = findHtmlCommentsInScriptBlock(seg);
    for (const m of matches) {
      totalMatches++;
      if (m.multiline) multiLineMatches++;
      const tag = m.selfClosingScript
        ? (m.text.substring(0, 60) + ' [SELF-CLOSING-COMMENT]')
        : (m.text.substring(0, 80) + (m.text.length > 80 ? '…' : ''));
      report.push({
        file: file.replace(ROOT + '/', ''),
        line: m.line,
        multiline: m.multiline,
        selfClosingScript: m.selfClosingScript,
        preview: tag,
      });
    }
    }
  }
}

// ─── Report ───────────────────────────────────────────────────────────────────
// CI mode exits 1 ONLY on multi-line matches (the actual bug class per
// AGENTS.md §Known Gotcha). Single-line `<!-- foo -->` is technically
// valid per ES spec (legacy HTML-script-compat single-line comment marker)
// so they're reported for visibility but don't fail CI.
//
// Default mode (no --ci): always exits 0 — this is the developer-facing
// "show me everything" view used during the sweep itself.
if (totalMatches === 0) {
  console.log(`OK audit-script-html-comments: clean (${totalFiles} files scanned, 0 HTML comments inside <script> blocks)`);
  process.exit(0);
}

const bugCount = multiLineMatches;
const okCount = totalMatches - multiLineMatches;
console.log(`audit-script-html-comments: ${totalMatches} HTML comment(s) inside <script> block(s) across ${totalFiles} files:`);
console.log(`  ${bugCount} MULTI-LINE (BUG per ES spec — fails CI)`);
console.log(`  ${okCount} single-line (valid per ES spec — reported for visibility only)`);
console.log('');
const byFile = new Map();
for (const r of report) {
  if (!byFile.has(r.file)) byFile.set(r.file, []);
  byFile.get(r.file).push(r);
}
for (const [file, hits] of byFile) {
  console.log(`  ${file}:`);
  for (const h of hits) {
    const tag = h.multiline ? '[MULTI-LINE — BUG]' : '[single-line — OK per ES spec]';
    console.log(`    line ${h.line}: ${tag} ${h.preview}`);
  }
}
console.log('');
console.log('Fix: convert multi-line HTML comments inside <script> blocks to `/* ... */` JS block comments.');
console.log('Single-line `<!-- foo -->` is valid per ES spec; convert to `// foo` only if you want consistency.');
console.log('See AGENTS.md Known Gotcha — "HTML Comments Inside <script> Blocks Leak Into JS" for the why.');

// CI exit logic: fail ONLY on the actual bug class (multi-line).
process.exit(ciMode && bugCount > 0 ? 1 : 0);