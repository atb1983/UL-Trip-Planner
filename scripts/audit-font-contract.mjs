#!/usr/bin/env node
/**
 * scripts/audit-font-contract.mjs
 * --------------------------------
 * Blocks the two ways this app silently loses its typography.
 *
 * WHY THIS EXISTS
 * The app ships exactly TWO families — Inter (body) and Sora (display) — and
 * every other family name in the source is a hope, not a fact. A `font-family`
 * naming a family with no `@font-face` renders in whatever the user's machine
 * happens to have, which is how a mono readout asked for "JetBrains Mono"
 * painted in Arial and looked like a different app (measured in Chromium:
 * 7 of the Trip Dialer's numeric readouts never painted the face they named,
 * and 3 of its `<button>`s computed `Arial` outright).
 *
 * The second half is the same defect from the other side: a rule that styles a
 * BUTTON's typography without naming a family. The UA stylesheet gives
 * `button` its own font, and `font` is NOT an inherited property, so a button
 * never picks up the body stack — it renders in the platform UI font. The
 * global reset in `_preamble.css` zeroes margins for form controls but states
 * no family for them, which is why the measured buttons read Arial.
 *
 * WHAT IT CHECKS
 *   1. (baselined) A `font-family`, a `font:` shorthand or a `--font-*` token
 *      that names a family with no `@font-face` anywhere in the sources.
 *   2. (baselined) A `<button>` that styles its own typography but is NEVER
 *      given a family by ANY rule — one finding per button, not per rule, and
 *      only when the button is the selector's SUBJECT (a styled `<span>`
 *      inside a button inherits the button's family and is fine).
 *
 * Both halves are BASELINED, not blocking-today: the repo already carries the
 * full migration queue (measured: unshipped families in 37 files, button rules
 * with no family in 83). The gate fails on GROWTH, and `--update` re-records
 * after a deliberate reduction — the same contract as `audit:attr-escaping`.
 * That is the honest shape here: the debt is real and enumerated, and a new
 * offender is a regression the gate can stop.
 *
 * WHY "NO @font-face" IS THE RIGHT TEST
 * A family the platform provides (Arial, Georgia, Segoe UI, Menlo) resolves on
 * the machine that has it and falls back on the one that does not, so naming it
 * is a bet on the user's OS rather than a declaration. The one exception worth
 * naming: CSS keywords (`serif`, `sans-serif`, `monospace`, `system-ui`, the
 * `ui-*` set) and the `-apple-system` / `BlinkMacSystemFont` system aliases are
 * NOT families to ship — they are how a stack says "and then anything sane" —
 * so they are never findings.
 *
 * LIMITS (documented, not hidden)
 *   • The SHIPPED set is every `@font-face` in the sources. A family injected
 *     at runtime by a font library (none in this app) would read as unshipped.
 *   • "Targets a button" = the `button` element in the selector, or a class
 *     that appears on a `<button>` in STATIC markup. A button built entirely
 *     from template interpolation is not in that set, so such a rule is not
 *     checked (it is still checked if the class is used statically anywhere).
 *   • This is a static model, not a rendering engine. It cannot see a family
 *     applied by a class the button inherits, only the ones it omits.
 *
 * Usage:
 *   node scripts/audit-font-contract.mjs            # gate (exit 1 on growth)
 *   node scripts/audit-font-contract.mjs --update   # rewrite the baseline
 *   node scripts/audit-font-contract.mjs --json     # machine-readable
 */

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const BASELINE_PATH = join(dirname(fileURLToPath(import.meta.url)), 'font-contract-baseline.json');

const SKIP_DIRS = new Set([
  'public', 'node_modules', '.git', '.freebuff', 'desktop', 'mobile',
  'proposal', 'docs', 'doc', 'fixtures', 'assets', '.kilo',
  // Vendored third-party CSS (Leaflet) states its own upstream font stacks; it
  // is not this repo's typography contract and is not ours to migrate.
  'vendor',
]);

export const KIND_UNSHIPPED = 'unshipped-family';
export const KIND_BUTTON = 'button-no-family';

/**
 * Keywords that are how a stack says "and then anything sane", not families to
 * ship. Everything here resolves without a download, so naming it is not a
 * broken promise. Deliberately excludes real OS families (Arial, Georgia,
 * Menlo, Segoe UI): those are the migration queue, not keywords.
 */
export const STACK_KEYWORDS = new Set([
  'serif', 'sans-serif', 'monospace', 'system-ui', 'cursive', 'fantasy',
  'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji',
  'fangsong', '-apple-system', 'blinkmacsystemfont',
]);

/** Global keywords — a value, never a family. */
const VALUE_KEYWORDS = /^(inherit|initial|unset|revert|revert-layer)$/i;

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');

/** A selector we can reason about; rejects JS-concatenation fragments. */
const CLEAN_SELECTOR = /^[A-Za-z0-9_.:#[\]()>,+~="'^\s|-]+$/;

const CSSISH = /^[.#&[\]\w*:>~ ,().-]*\{[^{}]*[:;][^{}]*\}?|^\s*@media[^{]*\{/;

export function walk(dir = projectRoot, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (statSync(full).isFile()) out.push(full);
  }
  return out;
}

/**
 * Harvest every place CSS can live: stylesheets, `<style>` blocks in HTML, and
 * CSS string literals in JS (module CSS is often built by string concat). Test
 * files are excluded — they carry synthetic CSS on purpose, and a gate that
 * fails on its own fixtures is a gate nobody runs.
 */
export function harvestCss(files) {
  const parts = [];
  for (const full of files) {
    const rel = relative(projectRoot, full).split('\\').join('/');
    if (/\.tests\./.test(rel)) continue;
    const isCss = /\.css$/.test(full);
    if (!isCss && !/\.(html|mjs|js)$/.test(full)) continue;
    let text;
    try { text = readFileSync(full, 'utf8'); } catch { continue; }
    if (isCss) { parts.push({ file: rel, text }); continue; }
    for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      parts.push({ file: rel, text: m[1] });
    }
    if (/\.(mjs|js)$/.test(full)) {
      for (const m of text.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
        if (CSSISH.test(m[1])) parts.push({ file: rel, text: m[1] });
      }
    }
  }
  return parts;
}

/** Every family an `@font-face` actually ships. Compared case-insensitively. */
export function shippedFamilies(parts) {
  const shipped = new Set();
  for (const part of parts) {
    for (const m of stripComments(part.text).matchAll(/@font-face\s*\{([^{}]*)\}/g)) {
      const ff = /font-family\s*:\s*([^;}]+)/.exec(m[1]);
      if (!ff) continue;
      const name = cleanFamily(ff[1]);
      if (name) shipped.add(name.toLowerCase());
    }
  }
  return shipped;
}

/**
 * One family token → a comparable name. Undoes the JS string escaping a
 * literal carries into HTML (`\'Inter\'` is the family Inter, not a family
 * called `\'Inter\'`), then strips quotes and any trailing property residue.
 */
export function cleanFamily(raw) {
  return String(raw)
    .replace(/\\(['"])/g, '$1')
    .replace(/!important\s*$/, '')
    .replace(/[;}]\s*$/, '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

/** Split a family stack on top-level commas only (a `var()` fallback nests). */
export function splitStack(value) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map(cleanFamily).filter(Boolean);
}

/**
 * The family list of a `font:` shorthand, per the CSS grammar
 * (`[style] [variant] [weight] [stretch] size[/line-height] family`).
 * Returns '' when there is no size — `font: inherit` and friends name no
 * family, and a shorthand we cannot place must not be guessed at.
 */
export function shorthandFamilies(value) {
  let v = String(value).replace(/!important\s*$/, '').trim();
  const size = /(?:^|\s)((?:xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large)|\d+(?:\.\d+)?(?:px|pt|pc|in|cm|mm|q|em|rem|ex|ch|vw|vh|vmin|vmax|%))(?:(?:\s*\/\s*[^\s;]+))?(?=\s|$)/;
  const m = size.exec(v);
  if (!m) return '';
  return v.slice(m.index + m[0].length).trim();
}

/** `--font-*` token definitions, so a token's stack is audited too. */
function tokenStacks(parts) {
  const stacks = new Map();
  for (const part of parts) {
    for (const m of stripComments(part.text).matchAll(/(--[\w-]*font[\w-]*)\s*:\s*([^;}]+)/g)) {
      if (!stacks.has(m[1])) stacks.set(m[1], m[2].trim());
    }
  }
  return stacks;
}

/** Expand `var(--token, fallback)` and bare `var(--token)` to the token's value. */
function expandVars(value, tokens) {
  return String(value)
    .replace(/var\(\s*(--[\w-]+)\s*,\s*([^)]*)\)/g, (all, tok, fallback) => {
      const def = tokens.get(tok);
      return def ? def : fallback;
    })
    .replace(/var\(\s*(--[\w-]+)\s*\)/g, (all, tok) => tokens.get(tok) || all);
}

/**
 * Every place a family is named: `font-family`, a `font:` shorthand and the
 * `--font-*` tokens. One owner for "what family did this code ask for", so a
 * token and a literal declaration are judged by the same rule.
 */
export function familyUses(parts) {
  const tokens = tokenStacks(parts);
  const uses = [];
  for (const part of parts) {
    const text = stripComments(part.text);
    for (const m of text.matchAll(/font-family\s*:\s*([^;}]+)/g)) {
      const line = text.slice(0, m.index).split('\n').length;
      for (const family of splitStack(expandVars(m[1], tokens))) {
        // A var() we cannot resolve is not a family name; the token that backs
        // it is audited on its own, so guessing here would invent findings.
        if (/^var\(/.test(family)) continue;
        uses.push({ file: part.file, line, family, via: 'font-family' });
      }
    }
    for (const m of text.matchAll(/(^|[;{\s])font\s*:\s*([^;}]+)/g)) {
      if (/font-/.test(m[2].slice(0, 12))) continue;   // font-size/family/… already read
      const line = text.slice(0, m.index + m[1].length).split('\n').length;
      const stack = shorthandFamilies(m[2]);
      if (!stack) continue;
      for (const family of splitStack(expandVars(stack, tokens))) {
        if (/^var\(/.test(family)) continue;
        uses.push({ file: part.file, line, family, via: 'font' });
      }
    }
  }
  for (const [token, value] of tokens) {
    for (const family of splitStack(expandVars(value, tokens))) {
      if (/^var\(/.test(family)) continue;
      uses.push({ file: '(token ' + token + ')', line: 0, family, via: 'token' });
    }
  }
  return uses;
}

/** Classes that appear on a `<button>` in STATIC markup. */
export function buttonClasses(files) {
  const classes = new Set();
  for (const full of files) {
    const rel = relative(projectRoot, full).split('\\').join('/');
    if (/\.tests\./.test(rel) || !/\.(html|mjs|js)$/.test(full)) continue;
    let text;
    try { text = readFileSync(full, 'utf8'); } catch { continue; }
    for (const m of text.matchAll(/<button\b([^>]*)>/g)) {
      // A template-built class attribute is not statically knowable.
      if (m[1].includes('${')) continue;
      const cls = /\bclass\s*=\s*["']([^"']+)["']/.exec(m[1]);
      if (!cls) continue;
      for (const c of cls[1].split(/\s+/)) {
        if (c && !c.includes('$') && !c.includes('{')) classes.add(c);
      }
    }
  }
  return classes;
}

const FONT_PROPS = /(^|[\s;{])font\s*:|font-family|font-size|font-weight|font-style|font-stretch|font-variant|font-feature/;
const NAMES_FAMILY = /font-family\s*:|(^|[\s;{])font\s*:/;

/**
 * The identity of a rule's SUBJECT — the last compound, the element the
 * selector actually matches. State/pseudo classes are dropped so
 * `.tp-metric-item` and `.tp-metric-item.active` are the same button.
 */
export function subjectKey(selector) {
  const compound = selector.split(/[\s>+~]+/).filter(Boolean).pop() || '';
  const id = /#([A-Za-z0-9_-]+)/.exec(compound);
  if (id) return '#' + id[1];
  const cls = /\.([A-Za-z0-9_-]+)/.exec(compound);
  if (cls) return '.' + cls[1];
  if (/(^|[\s.:>#~])button([\s.:>#~[]|$)/.test(compound)) return 'button';
  return null;
}

/** Every rule whose subject is a `<button>`, keyed by that button. */
export function buttonRuleGroups(parts, classes) {
  const groups = new Map();
  for (const part of parts) {
    const text = stripComments(part.text);
    for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1].trim().replace(/\s+/g, ' ');
      if (/^\s*@/.test(selector)) continue;
      // Only a selector we can read: a JS concatenation fragment would make
      // every class after it look like a button rule.
      if (!CLEAN_SELECTOR.test(selector) || /['"]/.test(selector)) continue;
      const decl = m[2];
      if (!FONT_PROPS.test(decl)) continue;
      const key = subjectKey(selector);
      if (!key) continue;
      const isButton = key === 'button'
        || (key.startsWith('.') && classes.has(key.slice(1)));
      if (!isButton) continue;
      if (!groups.has(key)) groups.set(key, { key, rules: [] });
      groups.get(key).rules.push({
        file: part.file,
        line: text.slice(0, m.index).split('\n').length,
        selector,
        namesFamily: NAMES_FAMILY.test(decl),
      });
    }
  }
  return groups;
}

/**
 * The model. Pure: give it the harvested parts, the shipped set and the button
 * classes, and it returns `{ kind, file, line, message }[]`.
 */
export function fontContractProblems({ parts, shipped, classes }) {
  const findings = [];

  for (const use of familyUses(parts)) {
    const lower = use.family.toLowerCase();
    if (VALUE_KEYWORDS.test(use.family)) continue;
    if (STACK_KEYWORDS.has(lower)) continue;
    if (shipped.has(lower)) continue;
    findings.push({
      kind: KIND_UNSHIPPED,
      file: use.file,
      line: use.line,
      family: use.family,
      message: `${use.file}${use.line ? ':' + use.line : ''}: \`${use.via}\` names "${use.family}", which no @font-face ships — it renders in whatever the user's machine happens to have. Use var(--font-body) / var(--font-display), or ship the face.`,
    });
  }

  for (const group of buttonRuleGroups(parts, classes).values()) {
    // The button STATES a family if ANY rule for it names one; a button whose
    // rules only ever set size/weight is the one rendering in Arial.
    if (group.rules.some((r) => r.namesFamily)) continue;
    const first = group.rules[0];
    findings.push({
      kind: KIND_BUTTON,
      file: first.file,
      line: first.line,
      selector: group.key,
      message: `${first.file}:${first.line}: the button \`${group.key}\` styles its own typography (${group.rules.length} rule(s), first \`${first.selector}\`) but NO rule ever names a family — \`font\` is not inherited, so it renders in the platform UI font (measured: Arial).`,
    });
  }

  return findings;
}

export function auditFontContract() {
  const files = walk(projectRoot);
  const parts = harvestCss(files);
  return fontContractProblems({ parts, shipped: shippedFamilies(parts), classes: buttonClasses(files) });
}

export function readBaseline() {
  try {
    const parsed = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
    return (parsed && parsed.files) || {};
  } catch { return {}; }
}

function perFile(findings) {
  const out = {};
  for (const f of findings) {
    if (!out[f.file]) out[f.file] = {};
    out[f.file][f.kind] = (out[f.file][f.kind] || 0) + 1;
  }
  return out;
}

const countAll = (per, kind) =>
  Object.values(per).reduce((n, byKind) => n + (byKind[kind] || 0), 0);

/** Growth over the baseline, per file and per kind. */
export function newFindings(findings, baseline) {
  const per = perFile(findings);
  const out = [];
  for (const [file, byKind] of Object.entries(per)) {
    const base = baseline[file] || {};
    for (const [kind, n] of Object.entries(byKind)) {
      const over = n - (base[kind] || 0);
      if (over > 0) {
        out.push({ kind, file, count: over, total: n, baselined: base[kind] || 0 });
      }
    }
  }
  // A baselined file that no longer has the finding at all is a REDUCTION, not
  // a failure: that is the queue shrinking, which is the point of the file.
  return out;
}

const IS_CLI_INVOCATION = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  const args = process.argv.slice(2);
  const findings = auditFontContract();
  const per = perFile(findings);
  const baseline = readBaseline();

  if (args.includes('--update')) {
    writeFileSync(BASELINE_PATH, JSON.stringify(
      { version: 1, updated: new Date().toISOString(), files: per }, null, 2) + '\n', 'utf8');
    console.log(`[audit:font-contract] baseline updated — ${Object.keys(per).length} files, `
      + `${countAll(per, KIND_UNSHIPPED)} unshipped-family and ${countAll(per, KIND_BUTTON)} button-no-family finding(s).`);
    process.exit(0);
  }

  const growth = newFindings(findings, baseline);

  if (args.includes('--json')) {
    console.log(JSON.stringify({
      shipped: [...shippedFamilies(harvestCss(walk(projectRoot)))],
      total: findings.length,
      baselined: { 'unshipped-family': countAll(per, KIND_UNSHIPPED), 'button-no-family': countAll(per, KIND_BUTTON) },
      growth,
    }, null, 2));
    process.exit(growth.length ? 1 : 0);
  }

  if (growth.length === 0) {
    console.log(`\u2713 audit-font-contract: no new font-contract findings.`);
    console.log(`  (${countAll(per, KIND_UNSHIPPED)} unshipped-family declaration(s) in `
      + `${Object.entries(per).filter(([, b]) => b[KIND_UNSHIPPED]).length} file(s) and `
      + `${countAll(per, KIND_BUTTON)} button rule(s) with no family in `
      + `${Object.entries(per).filter(([, b]) => b[KIND_BUTTON]).length} file(s) are baselined in `
      + `scripts/font-contract-baseline.json — the migration queue, not new debt.)`);
    process.exit(0);
  }

  console.error(`\u2717 audit-font-contract: ${growth.length} finding(s) beyond the baseline:`);
  for (const g of growth) {
    console.error(`    [${g.kind}] ${g.file} — ${g.count} new (${g.baselined} baselined, ${g.total} total)`);
    for (const f of findings.filter((x) => x.file === g.file && x.kind === g.kind).slice(0, 5)) {
      console.error(`        ${f.message}`);
    }
  }
  console.error('  Record a deliberate change with: node scripts/audit-font-contract.mjs --update');
  process.exit(1);
}
