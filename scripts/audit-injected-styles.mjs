#!/usr/bin/env node
/**
 * scripts/audit-injected-styles.mjs
 * ---------------------------------
 * Blocks the "stylesheet that silently lost its tail" bug class.
 *
 * WHY THIS EXISTS
 * Several widgets build their CSS as ONE long string concatenation assigned to
 * `style.textContent`. That makes a MISSING `+` a silent failure: the
 * expression legally ENDS at the literal that lost its plus, and every line
 * after it becomes a dead string-literal statement. Nothing throws, nothing
 * logs, and the stylesheet is simply shorter.
 *
 * Measured, in GearPackWidget.mjs: one dropped `+` on the `.gp-strat-pop-h`
 * rule truncated the injected sheet from 67,145 chars to 39,248 — 360 lines of
 * CSS, including every rule for the strategy popover. On the served app the
 * popover rendered unstyled (rows computed `inline-block` instead of `flex`)
 * and each row's hint overlapped its label by 15px. The user reported it as
 * "Gear checklist css is broken"; nothing in the build, lint, or console said
 * anything was wrong, because from JS's point of view the file was valid.
 *
 * WHAT IT CHECKS
 * Inside a multi-line concatenation assigned to a style/textContent property,
 * every line that is CONTINUING the chain must end in `+`. A line that closes a
 * literal without a `+` while the next non-comment line opens another literal
 * of the same assignment is a severed chain: those following literals are dead.
 *
 * This is a SOURCE-level check, so it needs no browser and no build.
 *
 * LIMITS (documented, not hidden)
 *   • Only concatenation chains written across multiple lines are seen. A
 *     chain assembled in a loop or built by a helper is out of scope.
 *   • It reports the shape, not the intent: a file that deliberately ends one
 *     statement and starts another is indistinguishable from a severed chain,
 *     so the trailing-literals rule below is what keeps that from firing.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');

/** Where an injected stylesheet may be built. Widgets own theirs; this is a
 *  small, explicit list rather than a scan, because the check is only about
 *  SOURCE shaped like a multi-line style concatenation. */
const ROOTS = ['src', 'js'];

/** Files that are not shipped source. */
const SKIP = /(?:^|\/)(?:node_modules|public|\.freebuff|\.kilo|dist|coverage)(?:\/|$)/;

const CODE_EXT = new Set(['.mjs', '.js', '.html']);

/** Walk a directory, yielding source files. */
function* walk(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = path.relative(ROOT, full);
    if (SKIP.test(rel)) continue;
    if (e.isDirectory()) yield* walk(full);
    else if (CODE_EXT.has(path.extname(e.name))) yield full;
  }
}

/** Strip a trailing `//` comment, respecting string literals. Returns the code
 *  part only — a `+` inside a string or a comment must not be read as
 *  continuation. */
function codeOf(line) {
  let out = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') { out += c + (line[i + 1] || ''); i++; continue; }
      if (c === quote) quote = null;
      out += c;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; out += c; continue; }
    if (c === '/' && line[i + 1] === '/') break;      // line comment
    out += c;
  }
  return out;
}

/** Does this line (code only) end the chain by continuing with `+`? */
function endsWithPlus(code) {
  const t = code.trim();
  return t.endsWith('+');
}

/** Does this line (code only) close a string literal (i.e. it ends one)? */
function closesLiteral(code) {
  const t = code.trim();
  // ends with a quote, possibly followed by `;` — but NOT a `+`
  return /['"]\s*;?$/.test(t);
}

/** Is this a CSS rule line? The bug class is a STYLESHEET losing its tail, and
 *  the overwhelming majority of legitimate chains that end without a `+` are
 *  HTML markup builders (`'</div>';`), which are correct. Scoping the check to
 *  literals that actually carry a CSS rule is what keeps it free of noise: the
 *  first version of this scan reported 40+ false positives for exactly that
 *  reason. */
function looksLikeCssRule(text) {
  const t = text.trim();
  /* Strip the quotes and the trailing `+` / `;`, then look for ONE complete
   * rule. Stripping first is what makes this work: the line is
   * `'.foo { … } ' +`, so a pattern anchored on the FIRST character tests the
   * quote, not the selector \u2014 which is how the first two versions of this
   * gate matched nothing and would have shipped as a no-op reporting a clean
   * tree while the very defect it was written for sat in the file. */
  const core = t.replace(/^[`'"]+/, '').replace(/[`'"]+\s*\+?\s*;?$/, '');
  if (!/\{[^{}]*\}/.test(core)) return false;
  const sel = core.split('{')[0].trim();
  /* A CSS selector, not a chunk of HTML or JS. The overwhelming majority of
   * chains that legitimately end without a `+` are HTML markup builders
   * (`'</div>';`), and they are what made the first, unscoped version of this
   * scan report 40+ false positives. */
  if (!sel) return false;
  return /^[.#]?[A-Za-z][A-Za-z0-9_.\-]*$/.test(sel) || /^[A-Za-z][A-Za-z0-9_.\-]*(\s+[.#]?[A-Za-z][A-Za-z0-9_.\-]*)*$/.test(sel);
}

/** The literal on this line is the START of a chain we are watching. */
function isCssChainStart(code) {
  return endsWithPlus(code) && looksLikeCssRule(code.trim());
}

export function findSeveredChains(rel, src) {
  const lines = src.split('\n');
  const findings = [];
  for (let i = 0; i < lines.length; i++) {
    const code = codeOf(lines[i]);
    // Only watch chains that are building CSS.
    if (!isCssChainStart(code)) continue;
    // Walk forward past blank lines and comments to the next real code line.
    let j = i + 1;
    while (j < lines.length) {
      const t = lines[j].trim();
      if (!t) { j++; continue; }
      if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) { j++; continue; }
      break;
    }
    if (j >= lines.length) continue;
    const nextCode = codeOf(lines[j]);
    const nextT = lines[j].trim();
    // The chain was building CSS and the next line is ANOTHER CSS rule that
    // does not continue it. That alone is NOT a defect: a stylesheet chain
    // legitimately ENDS on its last rule with `';` (there are real ones \u2014
    // `.atf-cc-review:hover` and the rest). The defect needs a THIRD signal: an
    // orphaned rule that is itself FOLLOWED by more CSS rules, which is exactly
    // what a severed chain produces (the dead literals keep going).
    if (!looksLikeCssRule(nextT) || !closesLiteral(nextCode) || endsWithPlus(nextCode)) continue;
    // Is there more CSS after it? If not, the chain simply ended here.
    let k = j + 1;
    let more = false;
    while (k < lines.length && k < j + 40) {
      const t2 = lines[k].trim();
      if (!t2) { k++; continue; }
      if (t2.startsWith('//') || t2.startsWith('/*') || t2.startsWith('*')) { k++; continue; }
      if (looksLikeCssRule(t2)) { more = true; }
      break;
    }
    if (more) findings.push({ rel, line: i + 1, orphanLine: j + 1, text: nextT.slice(0, 90) });
  }
  return findings;
}

/** Anti-no-op: the sweep must actually SEE chains, or a broken detector would
 *  read as a clean tree. */
function corpusFloor(all) {
  const continued = all.filter((x) => x.kind === 'continuation').length;
  const files = new Set(all.map((x) => x.rel)).size;
  return { continued, files };
}

export function auditInjectedStyles() {
  const findings = [];
  const corpus = [];
  for (const root of ROOTS) {
    for (const file of walk(path.join(ROOT, root))) {
      const rel = path.relative(ROOT, file);
      const src = fs.readFileSync(file, 'utf8');
      const lines = src.split('\n');
      // count real continuation lines (the corpus the detector reads)
      lines.forEach((l, n) => {
        if (isCssChainStart(codeOf(l))) corpus.push({ rel, kind: 'continuation', line: n + 1 });
      });
      findings.push(...findSeveredChains(rel, src));
    }
  }
  return { findings, corpus, floor: corpusFloor(corpus) };
}

function main() {
  const { findings, floor } = auditInjectedStyles();

  console.log('[audit:injected-styles] ' + (floor.files) + ' source file(s) scanned, ' +
    floor.continued + ' stylesheet continuation line(s) read');

  // Anti-no-op: if the sweep found nothing to read, the detector is broken, not
  // the tree clean. This is the difference between "no bug" and "not looking".
  if (floor.continued < 50) {
    console.error('✗ audit-injected-styles: the sweep read only ' + floor.continued +
      ' continuation line(s) (expected at least 50). The detector has stopped ' +
      'matching — that is a FAILURE, not a clean tree.');
    process.exit(1);
  }

  if (findings.length) {
    console.error('✗ audit-injected-styles: ' + findings.length +
      ' severed stylesheet concatenation(s) — the CSS after these lines is DEAD:');
    for (const f of findings) {
      console.error('    ' + f.rel + ':' + f.line +
        ' continues a chain, but line ' + f.orphanLine +
        ' closes a literal with no "+"');
      console.error('      ' + f.text);
    }
    console.error('  A missing "+" ends the expression legally: no error, no log,');
    console.error('  just a stylesheet that stops part way through. Add the "+".');
    process.exit(1);
  }

  console.log('✓ audit-injected-styles: no severed stylesheet concatenation.');
}

if (process.argv[1] && process.argv[1].endsWith('audit-injected-styles.mjs')) main();