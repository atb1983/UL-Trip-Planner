/**
 * styles.tests.js — canonical stylesheet cascade guards.
 * ======================================================
 * The partials in src/styles/styles/ are the CANONICAL CSS source; they are
 * concatenated into src/styles/Styles.html by scripts/rebuild-styles.mjs and
 * inlined into the app shell. Because every partial lands in one global
 * cascade, a single unscoped element rule becomes a default for the WHOLE app.
 *
 * That is how the retired setup screen's stylesheet leaked: `button { margin-top:
 * 25px }` (plus input/select/label spacing) silently applied to every control in
 * every panel, so each new surface had to spend its own `margin: 0` on it. Those
 * rules are now scoped to `#setup-view` (the screen they belong to, permanently
 * hidden), and the per-surface `margin: 0` neutralizers that only ever existed to
 * fight the leak have been retired — the global form-control reset in
 * _preamble.css is what zeroes them now (rule 6). This suite pins that contract:
 *
 *   1. No partial may give an unscoped form-control element selector a
 *      non-zero margin — the exact shape of the leak.
 *   2. src/styles/styles/_forms.css stays scoped to #setup-view, with no bare
 *      `button`/`input`/`label` rule left behind.
 *   3. The COMPOSED Styles.html carries the scoped rules and no unscoped
 *      button margin (composition can't smuggle the leak back).
 *   4. `.hidden` still has a global definition (the legacy fragment's copy was
 *      dropped as a duplicate — `display: none` must still exist somewhere).
 *   5. The reason rule 2 is safe: the shell still permanently hides
 *      `#setup-view`.
 *   6. `_preamble.css` still declares the GLOBAL form-control `margin: 0`
 *      reset. Measured in Chromium against real markup, that reset alone makes
 *      the retired per-surface neutralizers no-ops — so it is now the single
 *      owner of those zero margins and must not be dropped.
 *   7. No partial passes a fallback-less font token to the `font` SHORTHAND.
 *      `--font-body` / `--font-mono` are not defined by any stylesheet in the
 *      app, and an undefined var() in a shorthand is invalid at
 *      computed-value time — the WHOLE shorthand is dropped, silently, with no
 *      console error. A panel shipping `font: 700 10px/1 var(--font-body)`
 *      lost its size, weight, line-height and family at once and rendered its
 *      micro-labels at the inherited 13px.
 *
 * Run: node src/styles/styles.tests.js
 */

const fs = require('fs');
const path = require('path');

const STYLES_DIR = path.join(__dirname, 'styles');
const COMPOSED = path.join(__dirname, 'Styles.html');
const SHELL = path.join(__dirname, '..', 'shell', 'chrome', 'Shell.html');

const FORM_ELEMENTS = 'button|input|select|textarea|label|form';
const ELEMENT_ONLY = new RegExp(`^\\s*(?:${FORM_ELEMENTS})(?:\\s*,\\s*(?:${FORM_ELEMENTS}))*\\s*$`);

let pass = 0;
let fail = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(msg);
}

/** Every `selector { body }` pair in a stylesheet, comments stripped. */
function rules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ sel: m[1].trim(), body: m[2] });
  return out;
}

const partialNames = fs.readdirSync(STYLES_DIR).filter((f) => f.endsWith('.css'));
const partials = partialNames.map((name) => ({ name, css: fs.readFileSync(path.join(STYLES_DIR, name), 'utf8') }));

// ── 1. No unscoped form-control element rule may set a non-zero margin ──
const marginLeaks = [];
for (const { name, css } of partials) {
  for (const r of rules(css)) {
    if (!ELEMENT_ONLY.test(r.sel)) continue;
    for (const decl of r.body.matchAll(/(?:^|;)\s*margin(?:-(?:top|right|bottom|left))?\s*:\s*([^;]+)/g)) {
      const value = decl[1].trim().replace(/!important/gi, '').trim();
      if (!/^(0|0px|0%|none)$/.test(value)) marginLeaks.push(`${name}: ${r.sel} { margin…: ${value} }`);
    }
  }
}
assert(marginLeaks.length === 0,
  `unscoped form-control margins (a legacy leak): ${marginLeaks.join(' | ')}`);

// ── 1b. No unscoped form-control element rule may set width, padding,
//        font-size, or color defaults — the same cascade-leak class as
//        margins. A single `button { width: 100% }` or `select { color: #fff }`
//        in a partial silently becomes the app-wide default.
const CASCADE_PROPS = [
  { prop: 'width',        re: /(?:^|;)\s*width\s*:\s*([^;]+)/g,              label: 'width' },
  { prop: 'padding',      re: /(?:^|;)\s*padding(?:-(?:top|right|bottom|left))?\s*:\s*([^;]+)/g, label: 'padding' },
  { prop: 'font-size',    re: /(?:^|;)\s*font-size\s*:\s*([^;]+)/g,         label: 'font-size' },
  { prop: 'color',        re: /(?:^|;)\s*color\s*:\s*([^;]+)/g,             label: 'color' },
];
const cascadeLeaks = [];
for (const { name, css } of partials) {
  for (const r of rules(css)) {
    if (!ELEMENT_ONLY.test(r.sel)) continue;
    for (const { re, label } of CASCADE_PROPS) {
      const localRe = new RegExp(re.source, re.flags);
      for (const m of r.body.matchAll(localRe)) {
        const value = m[1].trim().replace(/!important/gi, '').trim();
        // width: auto is benign; padding: 0 is the reset; font-size/colour
        // are never zero-safe — any declaration on a bare element leaks.
        if (label === 'width' && /^(auto|100%)$/.test(value)) {
          cascadeLeaks.push(`${name}: ${r.sel} { ${label}: ${value} }`);
        } else if (label === 'padding' && /^(0|0px|0\s+0|0px\s+0px|0\s+0\s+0|0px\s+0px\s+0px|0\s+0\s+0\s+0|0px\s+0px\s+0px\s+0px)$/.test(value)) {
          // padding: 0 is benign — the preamble reset owns it
        } else if (label !== 'width' && label !== 'padding') {
          // font-size and color: ANY declaration on a bare element leaks
          cascadeLeaks.push(`${name}: ${r.sel} { ${label}: ${value} }`);
        } else if (label === 'padding') {
          cascadeLeaks.push(`${name}: ${r.sel} { ${label}: ${value} }`);
        }
      }
    }
  }
}
assert(cascadeLeaks.length === 0,
  `unscoped form-control cascade leaks (width/padding/font-size/color): ${cascadeLeaks.join(' | ')}`);

// ── 2. _forms.css is scoped to the retired setup screen ──
const forms = partials.find((p) => p.name === '_forms.css');
assert(!!forms, '_forms.css exists');
if (forms) {
  const unscoped = rules(forms.css).filter((r) => !/^#setup-view(\s|$)/.test(r.sel));
  assert(unscoped.length === 0,
    `_forms.css rules outside #setup-view: ${unscoped.map((r) => r.sel).join(' | ')}`);
  assert(!/(^|\n)\s*(button|input|select|label|textarea)\s*\{/.test(forms.css.replace(/\/\*[\s\S]*?\*\//g, '')),
    '_forms.css has no bare button/input/select/label rule');
  assert(/#setup-view button \{[\s\S]{0,200}?margin-top: 25px/.test(forms.css),
    'the legacy 25px CTA spacing survives, scoped to the screen that wanted it');
}

// ── 3. The composed stylesheet (src/styles/Styles.html) carries it ──
const composed = fs.readFileSync(COMPOSED, 'utf8');
const composedClean = composed.replace(/\/\*[\s\S]*?\*\//g, '');
assert(/#setup-view button \{/.test(composedClean),
  'composed Styles.html keeps the scoped legacy button rule');
assert(!/(^|\n)\s*button\s*\{[^}]*margin-top:\s*25px/.test(composedClean),
  'composed Styles.html has no unscoped button margin-top: 25px');
// Every scoped legacy rule reached the composition (a missing one means
// `npm run sync:styles` was not run after the partial changed).
const scopedInPartial = rules(forms.css).filter((r) => /^#setup-view/.test(r.sel)).length;
const scopedInComposed = (composedClean.match(/#setup-view /g) || []).length;
assert(scopedInComposed >= scopedInPartial,
  `composed Styles.html carries all ${scopedInPartial} scoped legacy rules (run: npm run sync:styles)`);

// ── 4. `.hidden` still has a global definition ──
const hiddenOwners = partials.filter((p) => /(^|\n)\s*\.hidden\s*\{[\s\S]{0,80}?display:\s*none/.test(p.css));
assert(hiddenOwners.length > 0,
  '.hidden still defined globally (dropping the legacy duplicate must not remove it)');

// ── 5. Why the scoped block is inert: the shell hides the screen ──
const shell = fs.readFileSync(SHELL, 'utf8');
assert(/#setup-view\s*\{[\s\S]{0,120}?display:\s*none\s*!important/.test(shell),
  'Shell.html still permanently hides #setup-view (the scoped block stays inert)');

// ── 6. The global form-control reset the retired neutralizers depend on ──
const preamble = partials.find((p) => p.name === '_preamble.css');
assert(!!preamble, '_preamble.css exists');
if (preamble) {
  const reset = rules(preamble.css).find((r) => ELEMENT_ONLY.test(r.sel));
  assert(!!reset, '_preamble.css declares the global form-control reset');
  assert(!!reset && /(?:^|;)\s*margin\s*:\s*0\s*($|;)/.test(reset.body),
    'the global form-control reset sets `margin: 0` — the retired per-surface neutralizers depend on it');
}

// ── 7. No fallback-less font token in a `font` shorthand ──
// A var() with no fallback that resolves to nothing makes the declaration
// invalid at computed-value time: every longhand the shorthand would set
// reverts to inherited, so the surface silently renders at the wrong size —
// the failure is invisible (no console warning, no parse error).
// The boundary matters: a rule's FIRST declaration is preceded by `{`, not `;`,
// and that is exactly where the Map panel's `font: 800 8px/1 var(--font-body)`
// sat — a `(?:^|;)`-only lookbehind would have missed the bug it exists for.
const BARE_FONT_TOKEN = /(?:^|[;{])\s*font\s*:[^;{}]*var\(\s*--font-[a-z-]+\s*\)/;
const shorthandOffenders = partials
  .filter((p) => BARE_FONT_TOKEN.test(p.css))
  .map((p) => p.name);
assert(shorthandOffenders.length === 0,
  'no font shorthand uses a fallback-less font token (the whole shorthand is dropped): '
  + shorthandOffenders.join(', '));

// Longhand `font-family` is more forgiving (it degrades to the inherited
// family) but the same trap silently discards the intended stack, so it needs
// the fallback too — the app's own convention uses one everywhere else
// (e.g. BriefingPanel's `var(--font-mono, 'JetBrains Mono', monospace)`).
const BARE_FONT_FAMILY = /(?:^|[;{])\s*font-family\s*:\s*var\(\s*--font-[a-z-]+\s*\)\s*(?:;|})?/;
const familyOffenders = partials
  .filter((p) => BARE_FONT_FAMILY.test(p.css))
  .map((p) => p.name);
assert(familyOffenders.length === 0,
  'no font-family uses a fallback-less font token: ' + familyOffenders.join(', '));

console.log(`\nstyles (cascade guards): ${pass} passed, ${fail} failed`);
for (const f of failures) console.log('  ✗ ' + f);
process.exitCode = fail ? 1 : 0;
