#!/usr/bin/env node
/**
 * scripts/audit-external-links.mjs
 * --------------------------------
 * Fails when an anchor that opens a new tab (`target="_blank"`) does not carry
 * `rel="noopener"`.
 *
 * WHY THIS EXISTS
 * A 2026-11 scan found five new-tab anchors with no `rel` at all, and one of them
 * was the journal/active-mission ACTIVITY LINK — a URL the user types into their
 * own trip. Without `noopener` that page runs with `window.opener` pointing at
 * the Trip Dialed tab, so a hostile destination can navigate it
 * (`window.opener.location = 'https://…'`) while the user believes they are just
 * looking at Strava. That is reverse tabnabbing: the app's own trusted origin
 * becomes the phishing hop, and AGENTS §3.6 requires `rel="noopener noreferrer"`
 * for exactly this.
 *
 * The five sites are fixed. This gate is what keeps the sixth from shipping,
 * because nothing else measures it: the links are template strings, so neither
 * the linter, `audit:attr-escaping` (it measures markup-in-text-attribute) nor
 * any browser test looks at `rel`.
 *
 * WHAT IT CHECKS
 *   1. Every `<a …>` tag in `src/` and `js/` whose attributes include
 *      `target="_blank"`, `target='_blank'` or `target=${…}` must have a `rel`
 *      attribute whose value contains `noopener`.
 *   2. Nothing else — `rel` is the whole property; `noreferrer` is privacy, not
 *      the opener leak, and is not required.
 *
 * LIMITS (documented, not hidden)
 *   • Tags are read from `<a` to the next `>`; a `>` inside an attribute value
 *     would shorten the tag. No such anchor exists today, and the failure mode
 *     is a missed finding, never a false one.
 *   • It is a SOURCE-level gate: an anchor assembled through indirection (a
 *     helper that concatenates `<a` and `target` separately) cannot be seen.
 *     That is a code-review question, not a gate question.
 *   • Test files are skipped on purpose: a fixture anchor is not a shipped link.
 *
 * Usage:
 *   node scripts/audit-external-links.mjs          # gate (exit 1 on findings)
 *   node scripts/audit-external-links.mjs --list   # print every new-tab anchor
 *
 * Zero findings are expected, and the safe state is quiet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOTS = ['src', 'js'];
const EXTS = new Set(['.html', '.mjs', '.js']);
const SKIP_DIR = new Set(['node_modules', 'dist', 'public', '.git', 'tests', '__tests__']);

const isTestFile = (name) => /\.(tests?|spec)\.(m?js|html)$/.test(name);

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (EXTS.has(path.extname(entry.name)) && !isTestFile(entry.name)) out.push(full);
  }
}

const ANCHOR = /<a\b[^>]*>/g;
const BLANK_TARGET = /target\s*=\s*(?:"_blank"|'_blank'|\$\{[^}]*\}|_blank\b)/;
const REL_NOOPENER = /rel\s*=\s*(?:"[^"]*\bnoopener\b[^"]*"|'[^']*\bnoopener\b[^']*'|\$\{[^}]*noopener[^}]*\})/;

const files = [];
for (const r of ROOTS) walk(path.join(ROOT, r), files);

const offenders = [];
const newTab = [];
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  if (!src.includes('_blank')) continue;
  let m;
  ANCHOR.lastIndex = 0;
  while ((m = ANCHOR.exec(src)) !== null) {
    const tag = m[0];
    if (!BLANK_TARGET.test(tag)) continue;
    const line = src.slice(0, m.index).split('\n').length;
    const rel = `${path.relative(ROOT, file)}:${line}`;
    newTab.push(rel);
    if (!REL_NOOPENER.test(tag)) offenders.push(`${rel}  ${tag.replace(/\s+/g, ' ').slice(0, 140)}`);
  }
}

const mode = process.argv[2];
if (mode === '--list') {
  console.log(`New-tab anchors (${newTab.length}):`);
  for (const l of newTab) console.log('  ' + l);
  process.exit(0);
}

if (offenders.length) {
  console.error(`✗ audit:external-links — ${offenders.length} new-tab anchor(s) keep a live window.opener:`);
  for (const o of offenders) console.error('  ' + o);
  console.error('\n  Add rel="noopener noreferrer" to the tag (AGENTS §3.6). A user-supplied');
  console.error('  destination with an opener can navigate the Trip Dialed tab.');
  process.exit(1);
}

console.log(`✓ audit:external-links — ${newTab.length} new-tab anchor(s), every one with rel="noopener"`);
