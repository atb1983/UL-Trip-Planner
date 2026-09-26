#!/usr/bin/env node
/**
 * scripts/audit-attr-escaping.mjs
 * --------------------------------
 * Blocks the "markup spliced into a text attribute" bug class.
 *
 * WHY THIS EXISTS
 * A `title=`, `aria-label=`, `placeholder=` or `alt=` is TEXT, not markup. When
 * a renderer concatenates a variable into one, the variable has to be escaped
 * for the attribute context — and if the variable is itself a fragment of HTML,
 * no amount of "it is our own markup" makes the result renderable. The
 * observed report was a `gp-sub-chip` whose tooltip read, verbatim:
 *
 *   title="Add gear this seciton (<div class="gp-group-h" …>…</div>) is
 *          missing something similar to this  Gloves"
 *
 * — a whole group header interpolated into the tooltip of a sibling row, which
 * also terminates the attribute at the first inner quote and corrupts every
 * attribute after it. The name of the variable is the tell: anything called
 * `…Html` / `…Markup` / `…InnerHTML` is a fragment, and a fragment has no
 * business being an attribute value.
 *
 * WHAT IT CHECKS
 *   1. (blocking, unbaselined) A text attribute whose value is a BARE
 *      fragment: a concatenated chunk that carries `<`, or an identifier
 *      shaped like markup. Zero findings are expected, so this fails the build
 *      the moment the pattern appears.
 *   2. (baselined) A text attribute whose value concatenates a BARE
 *      identifier of any shape — the i18n helpers and the project's `_esc*`
 *      family are accepted; everything else is recorded in
 *      `scripts/attr-escaping-baseline.json` and the gate fails only on
 *      GROWTH, exactly like `audit:gas-style`. This is the same list a
 *      migration would work through, so it is a work item rather than a
 *      wall of noise.
 *
 * LIMITS (documented, not hidden)
 *   • It reads string CONCATENATION only. A value built with a template
 *     literal, a `.replace()`, or assigned through `el.title = …` after
 *     render is out of scope; the fix for those is a code review, not a gate.
 *   • It cannot know whether a bare identifier is user-controlled. That is
 *     why check 1 (unambiguous — it is markup) is blocking and check 2 (a
 *     judgement call) is baselined: the gate never blocks on a guess.
 *   • `value=`, `src=` and `data-*` are deliberately NOT scanned: `value` is
 *     a plain word in ordinary JavaScript, and `data-*` holds ids and tokens
 *     by design, never user-visible copy.
 *
 * Usage:  node scripts/audit-attr-escaping.mjs            (exits 1 on a finding)
 *         node scripts/audit-attr-escaping.mjs --update   # rewrite the baseline
 *         node scripts/audit-attr-escaping.mjs --json     # machine-readable
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const projectRoot = path.resolve(fileURLToPath(import.meta.url), '..', '..');
const BASELINE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'attr-escaping-baseline.json');

/** Roots that ship to a browser or serve one. `.tests.js` is excluded: a
 *  fixture may legitimately build a deliberately-broken attribute. */
export const SCAN_DIRS = ['src', 'js', 'server', 'Utils'];

/** The text attributes. Deliberately not `value`/`src`/`data-*` — see LIMITS. */
export const TEXT_ATTRS = ['title', 'aria-label', 'aria-description', 'placeholder', 'alt', 'content'];

/** A name shaped like a markup fragment. Matching the NAME is what makes
 *  check 1 unambiguous: `escapeHtml(x)` is a helper, `rowHtml` is a fragment,
 *  and the two are told apart by the call parentheses, not by the substring. */
const MARKUP_NAME = /(?:^|[^A-Za-z0-9_$])(?:[A-Za-z0-9_$]*(?:Html|Markup|InnerHTML|Inner)$)/;

/** Escapers. Matched by the NAME, not an allowlist of them: the project has a
 *  local escaper per file (`_esc`, `_escHtml`, `_tdccEsc`, `_apiKeysEscape`,
 *  `_nfEscHtml`, `escHtml`, `tdEscapeHtml`, …) and an enumerated list would
 *  report 200 misses that are in fact escaped. A call whose name carries
 *  `Esc`/`escape` is taken at its word. */
const ESCAPE_HELPER = /(?:^|[^A-Za-z0-9_$])(?:_?(?:esc|escape)[A-Za-z0-9_$]*|[A-Za-z0-9_$]*(?:Esc|Escape)[A-Za-z0-9_$]*)\s*\(/;

/** i18n lookups return author-controlled copy, not user input. Accepted so the
 *  baseline records the places that pass a translation straight into an
 *  attribute rather than every one of them. Matched by the house shapes —
 *  `_t…`, `tt`, `tf`, a Capital-`T` suffix (`_brT`, `_tdccT`), `globalT`,
 *  `defaultT`, and the `S.t` namespace form — deliberately NOT a bare `t`,
 *  which would also whitelist `concat(`, `split(` and `import(`. */
const I18N_HELPER = /(?:\b_?t\w*|\btt|\btf|\bdefaultT|\bglobalT|\b[A-Za-z0-9_$]*T|\.t)\s*\(/;

/** A chunk is SAFE when it carries no interpolated data into the attribute.
 *  The cases, in the order they are decided:
 *
 *   • empty, or opening/closing on a quote — the attribute sits inside a
 *     single-quoted JS string, so a chunk's leading or trailing quote is the
 *     outer string's delimiter, not code.
 *   • pure arithmetic (`(idx + 1)`, `n * 2`) — a number is not a value that
 *     can break an attribute, and flagging it buries the real findings.
 *   • a conditional whose branches are ALL quoted literals
 *     (`(isPet ? 'e.g., Trail Dog' : 'e.g., Medic')`) — a per-call-site string
 *     table, not an interpolated value.
 *   • anything else is a BARE value and owes the attribute an escape. A chunk
 *     with no quote at all lands here, as does a template hole (`${…}`): a
 *     template literal inside an attribute is a defect whatever else it holds.
 */
const isLiteral = (chunk) => {
  const t = chunk.trim();
  if (!t) return true;
  const first = t[0];
  const last = t[t.length - 1];
  if (first === "'" || first === '"' || first === '`') return true;
  if (last === "'" || last === '"' || last === '`') return true;
  if (/^[\s\d+\-*/%().]*$/.test(t)) return true;
  if (!/['"`]/.test(t)) return false;
  if (t.includes('${')) return false;
  const stripped = t
    .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')
    .replace(/[A-Za-z0-9_$.]+/g, '');
  return /^[\s?:()!&|=<>+-]*$/.test(stripped);
};

export function walk(dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(?:mjs|js)$/.test(entry.name) && !/\.tests\.js$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Where a text attribute's value ENDS in the source. A renderer writes the
 *  attribute in one of two shapes and the detector has to see both:
 *
 *    A — everything inside one JS string:  '… title="Add gear to ' + esc(x) + '" …'
 *    B — the string is broken around it: '<button title="' + y + '" aria-label="…">'
 *
 *  In both, the attribute's closing `"` is the first one followed by the start
 *  of the NEXT attribute, the end of the tag, or the end of the JS expression —
 *  optionally after the outer string's own closing `'`. Anything earlier is
 *  part of the value. */
const VALUE_END = /"(?=\s*'?\s*(?:[A-Za-z_:][\w:.-]*\s*=|\/|[>\s;+&,)]|$))/;

const ATTR_OPENER = new RegExp('(?<![-:\\w])(' + TEXT_ATTRS.join('|') + ')\\s*=\\s*"', 'g');

/**
 * Every text-attribute value in `source` that is built by concatenation.
 *
 * @returns {Array<{attr: string, expr: string, line: number, offset: number}>}
 */
export function findDynamicAttrs(source) {
  const out = [];
  ATTR_OPENER.lastIndex = 0;
  let m;
  while ((m = ATTR_OPENER.exec(source))) {
    const start = m.index + m[0].length;
    const rest = source.slice(start);
    const end = rest.search(VALUE_END);
    const expr = end === -1 ? rest.split('\n')[0] : rest.slice(0, end);
    if (!expr.includes('+')) continue;
    out.push({
      attr: m[1],
      expr,
      offset: m.index,
      line: source.slice(0, m.index).split('\n').length,
    });
    ATTR_OPENER.lastIndex = start + (end === -1 ? expr.length : end);
  }
  return out;
}

/**
 * The chunks of a concatenated attribute value that carry data rather than
 * literal punctuation — i.e. the ones that owe the attribute an escape.
 */
export function bareChunks(expr) {
  return expr.split('+')
    .map((c) => c.trim())
    .filter((c) => c && !isLiteral(c) && !ESCAPE_HELPER.test(c) && !I18N_HELPER.test(c));
}

/** An attribute value may not be a fragment of markup: not a `<`, and not a
 *  variable named like one. This is the blocking half of the gate. */
export function markupFindings(rel, attr) {
  const fragment = bareChunks(attr.expr).filter((c) => c.includes('<') || MARKUP_NAME.test(c));
  if (!fragment.length) return null;
  return {
    kind: 'markup-in-attr',
    file: rel,
    line: attr.line,
    message: `${rel}:${attr.line} ${attr.attr}="…" is built from markup (${fragment.join(' + ')}). `
      + `A text attribute cannot carry a fragment — pass the plain text, or set it with .setAttribute()/el.title after render.`,
  };
}

/** A text attribute built from a bare identifier. Baselined, not blocking:
 *  the list is the migration queue, and some of these are provably safe.
 *  Fragments are EXCLUDED here so the two checks partition the space — a
 *  markup finding is never also counted as ordinary debt, which is what stops
 *  the baseline from quietly absorbing the blocking class on the next
 *  `--update`. */
export function unescapedFindings(rel, attr) {
  const bare = bareChunks(attr.expr).filter((c) => !(c.includes('<') || MARKUP_NAME.test(c)));
  if (!bare.length) return null;
  return {
    kind: 'unescaped-attr',
    file: rel,
    line: attr.line,
    message: `${rel}:${attr.line} ${attr.attr}="…" concatenates an unescaped value (${bare.join(' + ')}).`,
  };
}

export function readBaseline() {
  try {
    const parsed = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.files) return parsed;
  } catch (_) { /* absent or unreadable → an empty baseline */ }
  return { version: 1, updated: '', files: {} };
}

/** Blank out a comment without moving anything, so offsets and the line
 *  numbers derived from them still address the original text. Block comments
 *  are unambiguous. A line comment is only stripped when the `//` is not part
 *  of a URL and is not inside a quoted string — the quote count on the line is
 *  the tell, so `'https://…'` survives. */
export function blankComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => {
      for (let i = line.indexOf('//'); i !== -1 && i < line.length - 1; i = line.indexOf('//', i + 1)) {
        if (line[i - 1] === ':') continue;                       // https://
        const before = line.slice(0, i);
        const quotes = (before.match(/(?<!\\)['"]/g) || []).length;
        if (quotes % 2 === 1) continue;                        // inside a string
        return line.slice(0, i) + line.slice(i).replace(/[^\n]/g, ' ');
      }
      return line;
    })
    .join('\n');
}

export function harvest(root = projectRoot) {
  const markup = [];
  const unescaped = [];
  const perFile = {};
  for (const dir of SCAN_DIRS) {
    for (const abs of walk(path.join(root, dir))) {
      let source = '';
      try { source = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'); } catch (_) { continue; }
      // Comments are blanked, NOT deleted, so every offset (and the line
      // number derived from it) still points at the original text. A prose
      // comment that documents an attribute (`title="…"` in a note) is not an
      // attribute, and reading one as a finding is how an audit teaches people
      // to ignore it.
      source = blankComments(source);
      const rel = path.relative(root, abs).split(path.sep).join('/');
      let n = 0;
      for (const attr of findDynamicAttrs(source)) {
        const m = markupFindings(rel, attr);
        if (m) { markup.push(m); continue; }
        const u = unescapedFindings(rel, attr);
        if (u) { unescaped.push(u); n++; }
      }
      if (n) perFile[rel] = n;
    }
  }
  return { markup, unescaped, perFile };
}

export function auditAttrEscaping({ root = projectRoot } = {}) {
  const { markup, unescaped, perFile } = harvest(root);
  const baseline = readBaseline();
  const baseFiles = baseline.files || {};
  const violations = [];
  for (const rel of Object.keys(perFile)) {
    // Check 2 is a GROWTH gate: a file already recorded is a work item, not
    // a new finding. Check 1 (markup) is never baselined.
    if ((baseFiles[rel] || 0) >= perFile[rel]) continue;
    for (const f of unescaped) if (f.file === rel) violations.push(f);
  }
  return { violations, markup, unescaped, perFile, baseline: baseFiles };
}

const IS_CLI_INVOCATION = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  const args = process.argv.slice(2);
  const { violations, markup, unescaped, perFile } = auditAttrEscaping();

  if (args.includes('--update')) {
    const baseline = { version: 1, updated: new Date().toISOString(), files: perFile };
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n', 'utf8');
    const total = Object.values(perFile).reduce((a, b) => a + b, 0);
    console.log(`[audit:attr-escaping] baseline updated — ${Object.keys(perFile).length} files, ${total} unescaped attribute value(s).`);
    process.exit(0);
  }

  if (args.includes('--json')) {
    console.log(JSON.stringify({
      violations: violations.length,
      markup: markup.length,
      unescaped: unescaped.length,
      baselinedFiles: Object.keys(perFile).length,
    }, null, 2));
    process.exit(violations.length || markup.length ? 1 : 0);
  }

  console.log('[audit:attr-escaping] text attributes: ' + TEXT_ATTRS.join(', '));
  if (markup.length) {
    console.error(`✗ audit-attr-escaping: ${markup.length} attribute(s) built from markup:`);
    for (const f of markup) console.error(`    [${f.kind}]\n      ${f.message}`);
  }
  if (violations.length) {
    console.error(`✗ audit-attr-escaping: ${violations.length} new unescaped attribute value(s) beyond the baseline:`);
    for (const f of violations) console.error(`    [${f.kind}]\n      ${f.message}`);
  }
  if (!markup.length && !violations.length) {
    console.log(`✓ audit-attr-escaping: no text attribute is built from markup.`);
    console.log(`  (${unescaped.length} unescaped attribute value(s) across ${Object.keys(perFile).length} file(s) are baselined in scripts/attr-escaping-baseline.json — the migration queue, not new debt.)`);
    process.exit(0);
  }
  process.exit(1);
}
