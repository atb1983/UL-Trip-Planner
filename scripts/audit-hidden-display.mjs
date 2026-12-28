#!/usr/bin/env node
/**
 * scripts/audit-hidden-display.mjs
 * --------------------------------
 * Blocks the "hidden attribute that doesn't hide" bug class.
 *
 * WHY THIS EXISTS
 * The UA stylesheet's `[hidden] { display: none }` loses to EVERY author
 * `display` declaration, so an element JS hides with `el.hidden = true` keeps
 * painting whenever some stylesheet gives it a display value. Measured in a
 * real browser over the whole app: 57 of the elements JS hides had a competing
 * `display` rule, 11 of them with no protection at all, and the repo had grown
 * 175 per-component `[hidden]` band-aids — each one added after a user-visible
 * bug had already shipped. `_preamble.css` now owns the contract once
 * (`[hidden] { display: none !important }`), which resolves every non-important
 * display rule at once; what survives is the narrow set below.
 *
 * WHAT IT CHECKS
 *   1. The baseline exists in the preamble: one owner for the contract.
 *   2. No rule displays a `[hidden]` element (`[hidden] { display: flex }` and
 *      friends) — that would invert the attribute's meaning.
 *   3. For every element JS hides (its selector, resolved through
 *      getElementById / querySelector, one variable hop), no `display` rule can
 *      outrank the baseline. Importance beats specificity, so only an
 *      `!important` rule with specificity >= `[hidden]`'s can win; if one
 *      exists, the element needs its own `[hidden]` guard at least as strong.
 *
 * LIMITS (documented, not hidden)
 *   • A target reached only through a computed reference (a map, a template
 *     string, `refs[name]`) is not statically resolvable and is out of scope.
 *   • This is a cascade model, not a rendering engine. Every verdict below was
 *     verified against a real browser (163 toggle targets × 4,449 display
 *     rules, computing getComputedStyle() with the attribute set, with and
 *     without the guards); `scripts/audit-hidden-display.tests.js` pins the
 *     model's answers and `.freebuff/hidden-before-after.cjs` reproduces the
 *     measurement.
 *
 * Usage:  node scripts/audit-hidden-display.mjs      (exits 1 on any finding)
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');

const SKIP_DIRS = new Set([
  'public', 'node_modules', '.git', '.freebuff', 'desktop', 'mobile',
  'proposal', 'docs', 'fixtures', 'assets',
  // A NESTED WORKTREE (`.kilo/worktrees/…`) is another checkout of this same
  // project, not this repo's sources: a finding there pairs one tree's JS with
  // another tree's CSS and can never be fixed here. `check-parse5-fragile.mjs`
  // already excludes `.kilo` for the same reason — this audit was the one
  // still scanning it (its single red finding named a worktree file).
  '.kilo',
]);

export const PREAMBLE_PATH = 'src/styles/styles/_preamble.css';

/** The one owner for the contract: `[hidden] { display: none !important }`. */
export const BASELINE_RE = /\[hidden\][^{}]*\{[^{}]*display\s*:\s*none\s*!important/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (statSync(full).isFile()) out.push(full);
  }
  return out;
}

/** Specificity of a selector as [ids, classes/attrs/pseudo-classes, elements]. */
export function specificity(selector) {
  let s = selector.replace(/\\./g, '');
  const ids = (s.match(/#[\w-]+/g) || []).length;
  const classes = (s.match(/\.[\w-]+/g) || []).length;
  const attrs = (s.match(/\[[^\]]+\]/g) || []).length;
  const pseudoClasses = (s.match(/:(?!:)[\w-]+(\([^)]*\))?/g) || []).length;
  s = s.replace(/::[\w-]+(\([^)]*\))?/g, ' ');
  s = s.replace(/[.#][\w-]+/g, ' ').replace(/\[[^\]]+\]/g, ' ');
  const elements = (s.match(/(^|[\s>+~,(])([a-z][\w-]*)/gi) || []).length;
  return [ids, classes + attrs + pseudoClasses, elements];
}

const gteSpec = (a, b) => (a[0] !== b[0] ? a[0] > b[0]
  : a[1] !== b[1] ? a[1] > b[1] : a[2] >= b[2]);

/** `[hidden]` is itself an attribute selector: specificity [0,1,0]. */
export const SPEC_HIDDEN = specificity('[hidden]');

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');

const CSSISH = /^[.#&[\]\w*:>~ ,().-]*\{[^{}]*[:;][^{}]*\}|^\s*@media[^{]*\{/;

/**
 * Harvest every place CSS can live: stylesheets, `<style>` blocks in HTML, and
 * CSS string literals in JS (module CSS is often built by string concat).
 */
export function harvestCss(files) {
  const parts = [];
  for (const full of files) {
    const rel = relative(projectRoot, full).split('\\').join('/');
    // Test files carry synthetic CSS string literals on purpose; harvesting
    // them would make the gate fail on its own fixtures.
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

/** Split a selector list on top-level commas (not inside :is(...) etc). */
function splitSelectors(selector) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(selector.slice(start).trim());
  return out.filter(Boolean);
}

/** Every rule that declares display, with its selector + importance. */
export function collectRules(parts) {
  const out = [];
  for (const part of parts) {
    const text = stripComments(part.text);
    for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1].trim().replace(/\s+/g, ' ');
      if (/^\s*@/.test(selector)) continue;
      const decl = /display\s*:\s*([a-z-]+)\s*(!important)?/i.exec(m[2]);
      if (!decl) continue;
      // A selector LIST shares one declaration but each selector has its own
      // specificity. Summing the list's ids/classes would overstate it and
      // let a descendant selector in the list defeat an element's [hidden] guard.
      for (const one of splitSelectors(selector)) {
        out.push({ file: part.file, selector: one, display: decl[1], important: !!decl[2] });
      }
    }
  }
  return out;
}

/** Elements JS hides: the selector each toggle reaches (one variable hop). */
export function collectTargets(sources) {
  const targets = new Map(); // token -> [{file, line}]
  const STRING = "'([^']+)'|\"([^\"]+)\"";
  const selectorOf = (expr) => {
    const byId = new RegExp('getElementById\\(\\s*(?:' + STRING + ')\\s*\\)').exec(expr);
    if (byId) return '#' + (byId[1] || byId[2]);
    const byQuery = new RegExp('querySelector(?:All)?\\(\\s*(?:' + STRING + ')\\s*\\)').exec(expr);
    if (byQuery) return byQuery[1] || byQuery[2];
    return null;
  };
  // The element a selector reaches is the LAST compound's element
  // (`.gp-item.popover-open .gp-detail-pop` hides `.gp-detail-pop`, not
  // `.gp-item`), so the identity comes from there — id first, then the
  // compound's leading class.
  const tokenOf = (selector) => {
    const last = selector.split(/\s*>\s*|\s+/).filter(Boolean).pop() || '';
    const id = /#([A-Za-z_$][\w$-]*)/.exec(last);
    if (id) return id[1];
    const cls = /\.([A-Za-z_$][\w$-]*)/.exec(last);
    if (cls) return cls[1];
    return null;
  };
  const TOGGLE_RE = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*|getElementById\([^)]*\)|[A-Za-z_$][\w$]*\.querySelector\([^)]*\))\s*\.hidden\s*=|setAttribute\(\s*['"]hidden['"]|removeAttribute\(\s*['"]hidden['"]|toggleAttribute\(\s*['"]hidden['"]/g;

  for (const source of sources) {
    const { file: rel, text } = source;
    if (/\.tests\./.test(rel)) continue;
    const decls = new Map();
    for (const m of text.matchAll(/(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]{0,220})/g)) {
      if (!decls.has(m[1])) decls.set(m[1], m[2]);
    }
    for (const m of text.matchAll(TOGGLE_RE)) {
      let expr = m[1] || '';
      if (!expr) {
        const start = Math.max(
          text.lastIndexOf('\n', m.index) + 1,
          text.lastIndexOf(';', m.index) + 1,
          text.lastIndexOf('{', m.index) + 1,
        );
        expr = text.slice(start, m.index + 240);
      }
      let selector = selectorOf(expr);
      if (!selector) {
        const key = expr.trim();
        const decl = decls.get(key) || decls.get((/^([A-Za-z_$][\w$]*)/.exec(key) || [])[1]);
        if (decl) selector = selectorOf(decl);
      }
      if (!selector) continue;
      const token = tokenOf(selector);
      if (!token) continue;
      const line = text.slice(0, m.index).split('\n').length;
      if (!targets.has(token)) targets.set(token, []);
      targets.get(token).push({ file: rel, line });
    }
  }
  return targets;
}

export const tokenRe = (token) =>
  new RegExp('(^|[^\\w-])[.#]?' + token.replace(/-/g, '\\-') + '([^\\w-]|$)');

const isHiddenGuard = (selector) =>
  /\[hidden\]/.test(selector) && !/:not\(\s*\[hidden\]\s*\)/.test(selector);

/**
 * The cascade model. Pure: give it the preamble text, the harvested display
 * rules and the JS toggle targets, and it returns `{ kind, message }[]`.
 */
export function hiddenDisplayProblems({ preamble, rules, targets, preambleRe = BASELINE_RE, preamblePath = PREAMBLE_PATH }) {
  const findings = [];

  // ── 1. the baseline contract ────────────────────────────────────────────
  if (!preambleRe.test(stripComments(preamble || ''))) {
    findings.push({
      kind: 'baseline-missing',
      // Prose in an audit message, not a CSS rule this repo ships.
      // eslint-disable-next-line no-restricted-syntax
      message: `${preamblePath} must carry the one-owner contract \`[hidden] { display: none !important }\` — without it every author display rule beats the hidden attribute again.`,
    });
  }

  // ── 2. no rule may DISPLAY a [hidden] element ───────────────────────────
  for (const rule of rules) {
    if (!isHiddenGuard(rule.selector)) continue;
    if (rule.display === 'none') continue;
    findings.push({
      kind: 'hidden-shown',
      message: `${rule.file}: \`${rule.selector} { display: ${rule.display} }\` displays an element while it carries the hidden attribute — the attribute would mean the opposite of itself.`,
    });
  }

  // ── 3. nothing may outrank the baseline on a JS-hidden element ──────────
  for (const [token, uses] of targets) {
    const rx = tokenRe(token);
    const hits = rules.filter((r) => rx.test(r.selector) && r.display !== 'none');
    if (!hits.length) continue;
    // Only an `!important` rule at least as specific as `[hidden]` can beat the
    // baseline; a plain rule (however specific) cannot.
    const winners = hits.filter((r) => r.important && gteSpec(specificity(r.selector), SPEC_HIDDEN));
    if (!winners.length) continue;
    const guarded = rules.some((r) => r.display === 'none' && r.important
      && isHiddenGuard(r.selector) && rx.test(r.selector)
      && winners.every((w) => gteSpec(specificity(r.selector), specificity(w.selector))));
    if (guarded) continue;
    findings.push({
      kind: 'hidden-ineffective',
      // Prose in an audit message, not a CSS rule this repo ships.
      // eslint-disable-next-line no-restricted-syntax
      message: `${uses[0].file}:${uses[0].line} hides \`${token}\`, but \`${winners[0].selector}\` (${winners[0].file}) sets display: ${winners[0].display} !important with specificity >= [hidden] — the element keeps painting. Add a \`[hidden]\` guard at least as specific as that rule (also !important), or drop the unnecessary !important.`,
    });
  }

  return findings;
}

/** Run the audit over the real repo. Returns `{ kind, message }[]`. */
export function auditHiddenDisplay() {
  const files = walk(projectRoot);

  let preamble = '';
  let preambleError = null;
  try {
    preamble = readFileSync(join(projectRoot, PREAMBLE_PATH), 'utf-8');
  } catch (e) {
    preambleError = e;
  }

  const sources = files
    .filter((f) => /\.(mjs|js|html)$/.test(f))
    .map((f) => {
      const rel = relative(projectRoot, f).split('\\').join('/');
      try { return { file: rel, text: readFileSync(f, 'utf8') }; } catch { return null; }
    })
    .filter(Boolean);

  const findings = hiddenDisplayProblems({
    preamble: preambleError ? '' : preamble,
    rules: collectRules(harvestCss(files)),
    targets: collectTargets(sources),
  });
  if (preambleError) {
    findings.unshift({
      kind: 'baseline-missing',
      message: `${PREAMBLE_PATH} not readable: ${preambleError.message}`,
    });
  }
  return findings;
}

const IS_CLI_INVOCATION = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  const findings = auditHiddenDisplay();
  if (findings.length === 0) {
    console.log('\u2713 audit-hidden-display: every JS hidden toggle wins over the stylesheet ([hidden] baseline present).');
    process.exit(0);
  }
  console.error(`\u2717 audit-hidden-display: ${findings.length} finding(s):`);
  for (const f of findings) {
    console.error(`    [${f.kind}]`);
    console.error(`      ${f.message}`);
  }
  process.exit(1);
}
